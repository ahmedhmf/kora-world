import { BadRequestException, ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import { DataSource, EntityManager } from 'typeorm';
import { InfluencersService } from '../influencers.service';
import { OutreachActionInput, OutreachCreateInput, OutreachEditInput, QualificationInput, QualificationQuery } from './qualification.dto';
import { buildOutreach } from './outreach-template';

// Unknown values contribute no earned points and no evidence coverage. Creator location is NOT audience location.
const contact = "coalesce(q.contact_available, CASE WHEN nullif(trim(i.business_email),'') IS NOT NULL THEN true ELSE NULL END)";
const factors = [
  {value:'q.relevance',weight:30,points:'q.relevance * 6'},
  {value:'q.egypt_audience_pct',weight:25,points:'q.egypt_audience_pct / 4'},
  {value:'q.engagement_pct',weight:20,points:'least(q.engagement_pct,5) * 4'},
  {value:'q.quality',weight:10,points:'q.quality * 2'},
  {value:'q.consistency',weight:10,points:'q.consistency * 2'},
  {value:contact,weight:5,points:`CASE WHEN ${contact} THEN 5 ELSE 0 END`},
];
const score = 'round(' + factors.map(f => `coalesce(CASE WHEN ${f.value} IS NOT NULL THEN ${f.points} ELSE NULL END,0)`).join('+') + ')::int';
const coverage = factors.map(f => `(CASE WHEN ${f.value} IS NOT NULL THEN ${f.weight} ELSE 0 END)`).join('+');
const qualificationFields = `i.id, i.name, i.country, i.city, i.category, i.status,
  q.relevance, q.egypt_audience_pct::float AS "egyptAudiencePct", q.engagement_pct::float AS "engagementPct",
  q.quality, q.consistency, q.contact_available AS "contactAvailable", ${contact} AS "effectiveContact",
  q.evidence_url AS "evidenceUrl", q.review_notes AS "reviewNotes", q.reviewed_at AS "reviewedAt",
  q.ai_relevance AS "aiRelevance", q.ai_reason AS "aiReason", q.ai_source_url AS "aiSourceUrl",
  ${score} AS score, (${coverage}) AS coverage`;
const from = ' FROM marketing_influencers i LEFT JOIN marketing_influencer_qualifications q ON q.influencer_id=i.id';
const messageFields = `id, influencer_id AS "influencerId",language,channel,purpose,offer,content_note AS "contentNote",subject,body,status,revision,
  created_at AS "createdAt",updated_at AS "updatedAt",approved_at AS "approvedAt",sent_at AS "sentAt"`;

@Injectable()
export class QualificationService {
  constructor(private readonly db: DataSource, private readonly influencers: InfluencersService) {}

  async list(query: QualificationQuery) {
    const {search,status,offset=0,limit=25} = query;
    const params: unknown[] = [];
    const conditions: string[] = [];
    if (search?.trim()) {
      params.push('%' + search.trim() + '%');
      conditions.push(`(i.name ILIKE $${params.length} OR i.category ILIKE $${params.length} OR EXISTS
        (SELECT 1 FROM marketing_influencer_profiles p WHERE p.influencer_id=i.id AND p.username ILIKE $${params.length}))`);
    }
    if (status) { params.push(status); conditions.push('i.status=$' + params.length); }
    const where = conditions.length ? ' WHERE ' + conditions.join(' AND ') : '';
    const [{total}] = await this.db.query('SELECT count(*)::int AS total' + from + where, params);
    const items = await this.db.query('SELECT ' + qualificationFields + from + where +
      ' ORDER BY score DESC, coverage DESC, i.id DESC LIMIT $' + (params.length + 1) + ' OFFSET $' + (params.length + 2), [...params,limit,offset]);
    return {items,total,offset,limit};
  }

  async detail(id: number) {
    const [qualification] = await this.db.query('SELECT ' + qualificationFields + from + ' WHERE i.id=$1',[id]);
    if (!qualification) throw new NotFoundException('Creator not found');
    const creator = await this.influencers.findOne(id);
    const messages = await this.db.query('SELECT ' + messageFields + ' FROM marketing_outreach_messages WHERE influencer_id=$1 ORDER BY id DESC LIMIT 100',[id]);
    return {creator,qualification,messages};
  }

  async assess(id: number, input: QualificationInput, actor: number) {
    const hasAssessment = [input.relevance,input.egyptAudiencePct,input.engagementPct,input.quality,input.consistency,input.contactAvailable]
      .some(value => value !== null && value !== undefined);
    // Private audience insights may be provided by the creator: record what was reviewed in notes, never invent a public link.
    if (hasAssessment && !input.evidenceUrl?.trim() && !input.reviewNotes?.trim())
      throw new BadRequestException('Provide an evidence URL or describe the evidence reviewed');
    await this.db.transaction(async manager => {
      await this.lockCreator(manager,id);
      await manager.query(`INSERT INTO marketing_influencer_qualifications
        (influencer_id,relevance,egypt_audience_pct,engagement_pct,quality,consistency,contact_available,evidence_url,review_notes,reviewed_at,reviewed_by)
        VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,now(),$10)
        ON CONFLICT (influencer_id) DO UPDATE SET relevance=excluded.relevance,egypt_audience_pct=excluded.egypt_audience_pct,
        engagement_pct=excluded.engagement_pct,quality=excluded.quality,consistency=excluded.consistency,
        contact_available=excluded.contact_available,evidence_url=excluded.evidence_url,review_notes=excluded.review_notes,
        reviewed_at=excluded.reviewed_at,reviewed_by=excluded.reviewed_by`,
      [id,input.relevance ?? null,input.egyptAudiencePct ?? null,input.engagementPct ?? null,input.quality ?? null,input.consistency ?? null,
        input.contactAvailable ?? null,input.evidenceUrl?.trim() || null,input.reviewNotes?.trim() || null,actor]);
    });
    return this.detail(id);
  }

  private async lockCreator(manager: EntityManager, id:number) {
    const [creator] = await manager.query('SELECT id,name,status,business_email FROM marketing_influencers WHERE id=$1 FOR UPDATE',[id]);
    if (!creator) throw new NotFoundException('Creator not found');
    return creator;
  }

  async createDraft(id:number,input:OutreachCreateInput,actor:number) {
    return this.db.transaction(async manager => {
      const creator = await this.lockCreator(manager,id);
      if (creator.status === 'rejected') throw new ConflictException('Rejected creators cannot receive outreach');
      if (input.purpose === 'follow_up') {
        const [sent] = await manager.query("SELECT id FROM marketing_outreach_messages WHERE influencer_id=$1 AND status='sent' LIMIT 1",[id]);
        if (!sent) throw new ConflictException('Record an initial message as sent before drafting a follow-up');
      }
      const {subject,body} = buildOutreach(creator.name,input);
      const [message] = await manager.query(`INSERT INTO marketing_outreach_messages
        (influencer_id,language,channel,purpose,offer,content_note,subject,body,created_by)
        VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9) RETURNING ${messageFields}`,
      [id,input.language,input.channel,input.purpose,input.offer,input.contentNote?.trim() || null,subject,body,actor]);
      return message;
    });
  }

  async editDraft(id:number,messageId:number,input:OutreachEditInput) {
    if (!input.body.trim()) throw new BadRequestException('Draft message cannot be empty');
    return this.db.transaction(async manager => {
      const { message } = await this.lockMessage(manager,id,messageId,input.revision);
      if (message.status !== 'draft') throw new ConflictException('Only drafts can be edited');
      if (message.channel === 'email' && !input.subject?.trim()) throw new BadRequestException('Email subject required');
      await manager.query(`UPDATE marketing_outreach_messages SET subject=$3,body=$4,revision=revision+1,updated_at=now()
        WHERE influencer_id=$1 AND id=$2`,
      [id,messageId,message.channel === 'email' ? input.subject!.trim() : null,input.body.trim()]);
      const [updated] = await manager.query('SELECT ' + messageFields + ' FROM marketing_outreach_messages WHERE influencer_id=$1 AND id=$2',[id,messageId]);
      return updated;
    });
  }

  private async lockMessage(manager:EntityManager,id:number,messageId:number,revision:number) {
    const creator=await this.lockCreator(manager,id);
    const [message]=await manager.query('SELECT id,status,channel,revision,body FROM marketing_outreach_messages WHERE influencer_id=$1 AND id=$2 FOR UPDATE',[id,messageId]);
    if (!message) throw new NotFoundException('Outreach message not found');
    if (message.revision !== revision) throw new ConflictException('Message changed; refresh and retry');
    return {creator,message};
  }

  async action(id:number,messageId:number,input:OutreachActionInput,action:'approve'|'sent'|'discard',actor:number) {
    return this.db.transaction(async manager => {
      const {creator,message}=await this.lockMessage(manager,id,messageId,input.revision);
      if (creator.status === 'rejected' && action !== 'discard') throw new ConflictException('Rejected creators cannot receive outreach');
      if (action === 'approve' && message.status !== 'draft' ||
          action === 'sent' && message.status !== 'approved' ||
          action === 'discard' && !['draft','approved'].includes(message.status)) {
        throw new ConflictException('Invalid outreach status transition');
      }
      const status = action === 'approve' ? 'approved' : action === 'sent' ? 'sent' : 'discarded';
      const fields = action === 'approve' ? ',approved_by=$4,approved_at=now()' : action === 'sent' ? ',sent_by=$4,sent_at=now()' : '';
      await manager.query(`UPDATE marketing_outreach_messages SET status=$3,revision=revision+1,updated_at=now()${fields}
        WHERE influencer_id=$1 AND id=$2`, action === 'discard' ? [id,messageId,status] : [id,messageId,status,actor]);
      // This action records what a team member already sent externally; never sends anything.
      if (action === 'sent' && ['discovered','approved'].includes(creator.status)) {
        await manager.query("UPDATE marketing_influencers SET status='contacted',updated_at=now() WHERE id=$1",[id]);
      }
      const [updated] = await manager.query('SELECT ' + messageFields + ' FROM marketing_outreach_messages WHERE influencer_id=$1 AND id=$2',[id,messageId]);
      return updated;
    });
  }
}
