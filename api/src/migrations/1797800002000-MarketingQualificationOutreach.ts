import { MigrationInterface, QueryRunner } from 'typeorm';

export class MarketingQualificationOutreach1797800002000 implements MigrationInterface {
  name = 'MarketingQualificationOutreach1797800002000';
  async up(q: QueryRunner) {
    await q.query('ALTER TABLE marketing_scout_candidates ADD COLUMN ai_relevance integer CHECK (ai_relevance BETWEEN 0 AND 5)');
    await q.query(`CREATE TABLE marketing_influencer_qualifications (
      influencer_id integer PRIMARY KEY REFERENCES marketing_influencers(id) ON DELETE CASCADE,
      relevance integer CHECK (relevance BETWEEN 0 AND 5),
      egypt_audience_pct numeric(5,2) CHECK (egypt_audience_pct BETWEEN 0 AND 100),
      engagement_pct numeric(5,2) CHECK (engagement_pct BETWEEN 0 AND 100),
      quality integer CHECK (quality BETWEEN 0 AND 5),
      consistency integer CHECK (consistency BETWEEN 0 AND 5),
      contact_available boolean,
      evidence_url varchar(2048),
      review_notes varchar(2000),
      reviewed_at timestamptz,
      reviewed_by integer REFERENCES users(id) ON DELETE SET NULL,
      ai_relevance integer CHECK (ai_relevance BETWEEN 0 AND 5),
      ai_reason varchar(500),
      ai_source_url varchar(2048)
    )`);
    await q.query(`CREATE TABLE marketing_outreach_messages (
      id SERIAL PRIMARY KEY,
      influencer_id integer NOT NULL REFERENCES marketing_influencers(id) ON DELETE CASCADE,
      language varchar(5) NOT NULL CHECK (language IN ('ar','en')),
      channel varchar(20) NOT NULL CHECK (channel IN ('instagram','tiktok','facebook','youtube','email','whatsapp','other')),
      purpose varchar(20) NOT NULL CHECK (purpose IN ('initial','follow_up')),
      offer varchar(20) NOT NULL CHECK (offer IN ('product_trial','affiliate','both')),
      content_note varchar(500),
      subject varchar(200),
      body varchar(4000) NOT NULL,
      status varchar(20) NOT NULL DEFAULT 'draft' CHECK (status IN ('draft','approved','sent','discarded')),
      revision integer NOT NULL DEFAULT 1,
      created_by integer REFERENCES users(id) ON DELETE SET NULL,
      approved_by integer REFERENCES users(id) ON DELETE SET NULL,
      sent_by integer REFERENCES users(id) ON DELETE SET NULL,
      created_at timestamptz NOT NULL DEFAULT now(),
      updated_at timestamptz NOT NULL DEFAULT now(),
      approved_at timestamptz,
      sent_at timestamptz
    )`);
    await q.query('CREATE INDEX IDX_marketing_outreach_creator ON marketing_outreach_messages (influencer_id, id DESC)');
  }
  async down(q: QueryRunner) {
    await q.query('DROP TABLE marketing_outreach_messages');
    await q.query('DROP TABLE marketing_influencer_qualifications');
    await q.query('ALTER TABLE marketing_scout_candidates DROP COLUMN ai_relevance');
  }
}
