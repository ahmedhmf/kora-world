import { BadRequestException, ConflictException, Injectable, Logger, NotFoundException, OnModuleDestroy, OnModuleInit, ServiceUnavailableException } from '@nestjs/common';
import { DataSource } from 'typeorm';
import { ScoutImportInput, ScoutSettingsInput } from './scout.dto';
import { OPENAI_RUN_RESERVATION_CENTS, ScoutProviders } from './scout-provider';

const settingFields = `provider, schedule_enabled AS "scheduleEnabled", schedule_hour AS "scheduleHour",
  category, min_followers AS "minFollowers", max_followers AS "maxFollowers", candidate_limit AS "candidateLimit",
  monthly_run_limit AS "monthlyRunLimit", monthly_budget_cents AS "monthlyBudgetCents"`;
const candidateFields = `id, run_id AS "runId", platform, username, name, profile_url AS "profileUrl", source_url AS "sourceUrl",
  country, followers, category, reason, ai_relevance AS "aiRelevance", status, influencer_id AS "influencerId", created_at AS "createdAt"`;
const runFields = `id, provider, trigger, status, reserved_cents AS "reservedCents", estimated_cents AS "estimatedCents",
  usage, discovered, saved, error, started_at AS "startedAt", finished_at AS "finishedAt"`;
const monthWhere = "started_at >= date_trunc('month', now() AT TIME ZONE 'UTC') AT TIME ZONE 'UTC'";
const usageSql = `SELECT count(*)::int AS runs, coalesce(sum(greatest(reserved_cents, coalesce(estimated_cents,0))),0)::int AS cents FROM marketing_scout_runs WHERE ${monthWhere}`;

export function cairoSlot(now: Date) {
  const values = Object.fromEntries(new Intl.DateTimeFormat('en-CA', { timeZone:'Africa/Cairo', year:'numeric',
    month:'2-digit', day:'2-digit', hour:'2-digit', hourCycle:'h23' }).formatToParts(now).map(p => [p.type,p.value]));
  return { day: values.year + '-' + values.month + '-' + values.day, hour: Number(values.hour) };
}

export function remainingBudget(settings: ScoutSettingsInput, usage: {runs: number; cents: number}) {
  const reserve = settings.provider === 'openai' ? OPENAI_RUN_RESERVATION_CENTS : 0;
  return { reserve, allowed: usage.runs < settings.monthlyRunLimit &&
    (reserve === 0 || usage.cents + reserve <= settings.monthlyBudgetCents) };
}

@Injectable()
export class ScoutService implements OnModuleInit, OnModuleDestroy {
  private timer?: ReturnType<typeof setInterval>;
  private ticking = false;
  private readonly logger = new Logger(ScoutService.name);
  constructor(private readonly db: DataSource, private readonly providers: ScoutProviders) {}

  onModuleInit() {
    // All replicas may tick. DB reservation + unique running index serialize them.
    this.timer = setInterval(() => void this.tick(), 60_000);
    this.timer.unref?.();
  }
  onModuleDestroy() { if (this.timer) clearInterval(this.timer); }

  private async tick() {
    if (this.ticking) return;
    this.ticking = true;
    try {
      await this.cleanup();
      if (this.providers.enabled()) await this.start('scheduled');
    } catch (error) {
      // Disabled provider, exhausted budget or ongoing run are expected scheduler outcomes.
      if (!(error instanceof ConflictException || error instanceof ServiceUnavailableException))
        this.logger.warn('Marketing scout scheduler could not complete its check');
    } finally { this.ticking = false; }
  }

  private async cleanup() {
    // A worker that died after reserving receives no automatic retry. Keep charge reservation.
    await this.db.query("UPDATE marketing_scout_runs SET status='failed', error='Worker interrupted or timed out', finished_at=now() WHERE status='running' AND started_at < now() - interval '10 minutes'");
    // Public YouTube API snapshots are transient; no subscriber metrics are copied to imported creator records.
    await this.db.query(`DELETE FROM marketing_scout_candidates c USING marketing_scout_runs r
      WHERE c.run_id=r.id AND r.provider='youtube' AND c.created_at < now() - interval '29 days'`);
  }

  async snapshot() {
    await this.cleanup();
    const [settings] = await this.db.query('SELECT ' + settingFields + ' FROM marketing_scout_settings WHERE id=1');
    const [usage] = await this.db.query(usageSql);
    const runs = await this.db.query('SELECT ' + runFields + ' FROM marketing_scout_runs ORDER BY id DESC LIMIT 20');
    const candidates = await this.db.query('SELECT ' + candidateFields + " FROM marketing_scout_candidates WHERE status='pending' ORDER BY ai_relevance DESC NULLS LAST, id DESC LIMIT 100");
    const [{ pending }] = await this.db.query("SELECT count(*)::int AS pending FROM marketing_scout_candidates WHERE status='pending'");
    return { settings, usage, runs, candidates, pending, reserveCents: OPENAI_RUN_RESERVATION_CENTS,
      providers: { enabled: this.providers.enabled(), openai: this.providers.ready('openai'), youtube: this.providers.ready('youtube') } };
  }

  async updateSettings(input: ScoutSettingsInput) {
    if (input.minFollowers > input.maxFollowers) throw new BadRequestException('Minimum followers must not exceed maximum followers');
    if (input.scheduleEnabled && !this.providers.ready(input.provider)) throw new BadRequestException('Configure and enable the provider before scheduling');
    await this.db.query(`UPDATE marketing_scout_settings SET provider=$1,schedule_enabled=$2,schedule_hour=$3,category=$4,
      min_followers=$5,max_followers=$6,candidate_limit=$7,monthly_run_limit=$8,monthly_budget_cents=$9 WHERE id=1`,
    [input.provider,input.scheduleEnabled,input.scheduleHour,input.category,input.minFollowers,input.maxFollowers,input.candidateLimit,input.monthlyRunLimit,input.monthlyBudgetCents]);
    return this.snapshot();
  }

  async start(trigger: 'manual' | 'scheduled' = 'manual') {
    await this.cleanup();
    const run = await this.db.transaction(async manager => {
      const [row] = await manager.query('SELECT ' + settingFields + ', last_scheduled_day AS "lastScheduledDay" FROM marketing_scout_settings WHERE id=1 FOR UPDATE');
      const { lastScheduledDay, ...settings } = row as ScoutSettingsInput & {lastScheduledDay: string | null};
      const slot = cairoSlot(new Date());
      if (trigger === 'scheduled' && (!settings.scheduleEnabled || slot.hour < settings.scheduleHour || lastScheduledDay === slot.day)) return null;
      if (!this.providers.ready(settings.provider)) throw new ServiceUnavailableException('Scout provider is disabled or not configured on the server');
      const [active] = await manager.query("SELECT id FROM marketing_scout_runs WHERE status='running' LIMIT 1");
      if (active) throw new ConflictException('A scout run is already in progress');
      const [usage] = await manager.query(usageSql);
      const budget = remainingBudget(settings, usage);
      if (!budget.allowed) throw new ConflictException('Monthly run or estimated budget limit reached');
      const [run] = await manager.query(`INSERT INTO marketing_scout_runs (provider,trigger,config,reserved_cents)
        VALUES ($1,$2,$3::jsonb,$4) RETURNING id`, [settings.provider,trigger,JSON.stringify(settings),budget.reserve]);
      if (trigger === 'scheduled') await manager.query('UPDATE marketing_scout_settings SET last_scheduled_day=$1 WHERE id=1', [slot.day]);
      return { id: run.id as number, settings };
    });
    if (!run) return null;
    // Do not block the HTTP request or expose an external provider error or credential.
    void this.execute(run.id, run.settings).catch(() => this.logger.error('Could not persist scout run outcome'));
    return { id: run.id };
  }

  private async execute(id: number, config: ScoutSettingsInput) {
    try {
      const result = await this.providers.search(config);
      await this.db.transaction(async manager => {
        const [run] = await manager.query('SELECT status FROM marketing_scout_runs WHERE id=$1 FOR UPDATE', [id]);
        if (run?.status !== 'running') return;
        let saved = 0;
        for (const c of result.candidates) {
          const [known] = await manager.query('SELECT id FROM marketing_influencer_profiles WHERE (platform=$1 AND username=$2) OR profile_url=$3 LIMIT 1', [c.platform,c.username,c.profileUrl]);
          if (known) continue;
          const rows = await manager.query(`INSERT INTO marketing_scout_candidates (run_id,platform,username,name,profile_url,source_url,country,followers,category,reason,ai_relevance)
            VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11) ON CONFLICT DO NOTHING RETURNING id`,
          [id,c.platform,c.username,c.name,c.profileUrl,c.sourceUrl,c.country,c.followers,c.category,c.reason,c.aiRelevance ?? null]);
          saved += rows.length;
        }
        await manager.query(`UPDATE marketing_scout_runs SET status='completed', finished_at=now(), usage=$2::jsonb, estimated_cents=$3, discovered=$4, saved=$5
          WHERE id=$1`, [id,JSON.stringify(result.usage),result.estimatedCents,result.candidates.length,saved]);
      });
    } catch (error) {
      const raw = error instanceof Error ? error.message : '';
      // Provider error bodies, URLs and arbitrary exception messages can contain secrets. Only known sanitized messages are persisted.
      const message = /^Provider request failed \(HTTP \d{3}\)$/.test(raw) ? raw :
        ['Provider response incomplete','No web search was performed','Scout provider is disabled or not configured'].includes(raw) ? raw : 'Provider request or response processing failed';
      await this.db.query("UPDATE marketing_scout_runs SET status='failed', error=$2, finished_at=now() WHERE id=$1 AND status='running'", [id,message]);
    }
  }

  async dismiss(id: number) {
    return this.db.transaction(async manager => {
      const [candidate] = await manager.query('SELECT status FROM marketing_scout_candidates WHERE id=$1 FOR UPDATE', [id]);
      if (!candidate) throw new NotFoundException('Candidate not found');
      if (candidate.status !== 'pending') throw new ConflictException('Candidate already reviewed');
      await manager.query("UPDATE marketing_scout_candidates SET status='dismissed' WHERE id=$1", [id]);
      return { id };
    });
  }

  async importCandidate(id: number, input: ScoutImportInput) {
    if (!input.name.trim()) throw new BadRequestException('Enter the confirmed creator name');
    try {
      return await this.db.transaction(async manager => {
        const [candidate] = await manager.query(`SELECT c.*, r.provider FROM marketing_scout_candidates c JOIN marketing_scout_runs r ON r.id=c.run_id
          WHERE c.id=$1 FOR UPDATE OF c`, [id]);
        if (!candidate) throw new NotFoundException('Candidate not found');
        if (candidate.status !== 'pending') throw new ConflictException('Candidate already reviewed');
        if (candidate.provider === 'youtube' && new Date(candidate.created_at).getTime() < Date.now() - 29 * 86400000)
          throw new ConflictException('Candidate snapshot expired');
        const [known] = await manager.query('SELECT id FROM marketing_influencer_profiles WHERE (platform=$1 AND username=$2) OR profile_url=$3 LIMIT 1',
          [candidate.platform,candidate.username,candidate.profile_url]);
        if (known) throw new ConflictException('A creator with this profile already exists');
        const [creator] = await manager.query(`INSERT INTO marketing_influencers (name,country,category,status,notes)
          VALUES ($1,$2,$3,'discovered',$4) RETURNING id`,
        [input.name.trim(),input.country,candidate.category,'Scout suggestion reviewed for import; source and metrics require manual verification.']);
        await manager.query(`INSERT INTO marketing_influencer_profiles (influencer_id,platform,username,profile_url,source_url,followers,verified_at)
          VALUES ($1,$2,$3,$4,$5,$6,NULL)`, [creator.id,candidate.platform,candidate.username,candidate.profile_url,candidate.source_url,
          candidate.provider === 'youtube' ? null : candidate.followers]);
        if (candidate.provider === 'openai') {
          await manager.query(`INSERT INTO marketing_influencer_qualifications (influencer_id,ai_relevance,ai_reason,ai_source_url)
            VALUES ($1,$2,$3,$4)`, [creator.id,candidate.ai_relevance,candidate.reason,candidate.source_url]);
        }
        await manager.query("UPDATE marketing_scout_candidates SET status='imported', influencer_id=$2 WHERE id=$1", [id,creator.id]);
        return { influencerId: creator.id as number };
      });
    } catch (error) {
      if ((error as {code?: string}).code === '23505') throw new ConflictException('A creator with this profile already exists');
      throw error;
    }
  }
}
