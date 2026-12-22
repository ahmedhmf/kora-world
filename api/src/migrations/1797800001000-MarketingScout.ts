import { MigrationInterface, QueryRunner } from 'typeorm';

export class MarketingScout1797800001000 implements MigrationInterface {
  name = 'MarketingScout1797800001000';
  async up(q: QueryRunner) {
    await q.query(`CREATE TABLE marketing_scout_settings (
      id integer PRIMARY KEY CHECK (id = 1),
      provider varchar(20) NOT NULL DEFAULT 'openai' CHECK (provider IN ('openai','youtube')),
      schedule_enabled boolean NOT NULL DEFAULT false,
      schedule_hour integer NOT NULL DEFAULT 8 CHECK (schedule_hour BETWEEN 0 AND 23),
      category varchar(100) NOT NULL DEFAULT 'football skills',
      min_followers integer NOT NULL DEFAULT 2000 CHECK (min_followers >= 0),
      max_followers integer NOT NULL DEFAULT 30000 CHECK (max_followers >= min_followers),
      candidate_limit integer NOT NULL DEFAULT 10 CHECK (candidate_limit BETWEEN 1 AND 20),
      monthly_run_limit integer NOT NULL DEFAULT 10 CHECK (monthly_run_limit BETWEEN 1 AND 100),
      monthly_budget_cents integer NOT NULL DEFAULT 500 CHECK (monthly_budget_cents BETWEEN 0 AND 10000),
      last_scheduled_day varchar(10)
    )`);
    await q.query('INSERT INTO marketing_scout_settings (id) VALUES (1)');
    await q.query(`CREATE TABLE marketing_scout_runs (
      id SERIAL PRIMARY KEY,
      provider varchar(20) NOT NULL CHECK (provider IN ('openai','youtube')),
      trigger varchar(20) NOT NULL CHECK (trigger IN ('manual','scheduled')),
      status varchar(20) NOT NULL DEFAULT 'running' CHECK (status IN ('running','completed','failed')),
      config jsonb NOT NULL,
      reserved_cents integer NOT NULL CHECK (reserved_cents >= 0),
      estimated_cents integer,
      usage jsonb,
      discovered integer NOT NULL DEFAULT 0,
      saved integer NOT NULL DEFAULT 0,
      error varchar(500),
      started_at timestamptz NOT NULL DEFAULT now(),
      finished_at timestamptz
    )`);
    await q.query('CREATE INDEX IDX_marketing_scout_run_start ON marketing_scout_runs(started_at)');
    await q.query("CREATE UNIQUE INDEX UQ_marketing_scout_active ON marketing_scout_runs ((1)) WHERE status = 'running'");
    await q.query(`CREATE TABLE marketing_scout_candidates (
      id SERIAL PRIMARY KEY,
      run_id integer NOT NULL REFERENCES marketing_scout_runs(id),
      platform varchar(20) NOT NULL CHECK (platform IN ('instagram','tiktok','youtube','facebook')),
      username varchar(150) NOT NULL,
      name varchar(150) NOT NULL,
      profile_url varchar(2048) NOT NULL,
      source_url varchar(2048) NOT NULL,
      country varchar(2),
      followers integer CHECK (followers >= 0),
      category varchar(100) NOT NULL,
      reason varchar(500) NOT NULL,
      status varchar(20) NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','imported','dismissed')),
      influencer_id integer REFERENCES marketing_influencers(id) ON DELETE SET NULL,
      created_at timestamptz NOT NULL DEFAULT now(),
      UNIQUE(platform, username),
      UNIQUE(profile_url)
    )`);
    await q.query('CREATE INDEX IDX_marketing_scout_candidate_status ON marketing_scout_candidates(status, created_at)');
  }
  async down(q: QueryRunner) {
    await q.query('DROP TABLE marketing_scout_candidates');
    await q.query('DROP TABLE marketing_scout_runs');
    await q.query('DROP TABLE marketing_scout_settings');
  }
}
