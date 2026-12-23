import { MigrationInterface, QueryRunner } from 'typeorm';

export class MarketingCampaigns1797800003000 implements MigrationInterface {
  name = 'MarketingCampaigns1797800003000';
  async up(q: QueryRunner) {
    await q.query(`CREATE TABLE marketing_campaigns (
      id SERIAL PRIMARY KEY,
      name varchar(150) NOT NULL,
      objective varchar(500) NOT NULL,
      start_date date,
      end_date date,
      budget_minor integer NOT NULL CHECK (budget_minor BETWEEN 0 AND 1000000000),
      status varchar(20) NOT NULL DEFAULT 'draft' CHECK (status IN ('draft','active','completed','cancelled')),
      notes varchar(2000),
      created_by integer REFERENCES users(id) ON DELETE SET NULL,
      created_at timestamptz NOT NULL DEFAULT now(),
      updated_at timestamptz NOT NULL DEFAULT now(),
      CHECK (start_date IS NULL OR end_date IS NULL OR start_date <= end_date)
    )`);
    await q.query(`CREATE TABLE marketing_campaign_participants (
      id SERIAL PRIMARY KEY,
      campaign_id integer NOT NULL REFERENCES marketing_campaigns(id) ON DELETE RESTRICT,
      influencer_id integer NOT NULL REFERENCES marketing_influencers(id) ON DELETE RESTRICT,
      status varchar(24) NOT NULL DEFAULT 'planned' CHECK (status IN ('planned','accepted','content_published','completed','withdrawn')),
      deliverables varchar(1000),
      content_url varchar(2048),
      notes varchar(2000),
      created_at timestamptz NOT NULL DEFAULT now(),
      updated_at timestamptz NOT NULL DEFAULT now(),
      UNIQUE(campaign_id,influencer_id),
      UNIQUE(id,campaign_id),
      CHECK (status <> 'content_published' OR content_url IS NOT NULL)
    )`);
    await q.query(`CREATE TABLE marketing_gifts (
      id SERIAL PRIMARY KEY,
      campaign_id integer NOT NULL REFERENCES marketing_campaigns(id) ON DELETE RESTRICT,
      participant_id integer NOT NULL,
      status varchar(20) NOT NULL DEFAULT 'draft' CHECK (status IN ('draft','approved','dispatched','delivered','cancelled')),
      shipping_minor integer NOT NULL CHECK (shipping_minor BETWEEN 0 AND 1000000000),
      total_minor integer NOT NULL CHECK (total_minor BETWEEN 0 AND 1000000000),
      notes varchar(2000),
      tracking_reference varchar(160),
      created_by integer REFERENCES users(id) ON DELETE SET NULL,
      approved_by integer REFERENCES users(id) ON DELETE SET NULL,
      dispatched_by integer REFERENCES users(id) ON DELETE SET NULL,
      delivered_by integer REFERENCES users(id) ON DELETE SET NULL,
      created_at timestamptz NOT NULL DEFAULT now(),
      approved_at timestamptz,
      dispatched_at timestamptz,
      delivered_at timestamptz,
      updated_at timestamptz NOT NULL DEFAULT now(),
      FOREIGN KEY(participant_id,campaign_id) REFERENCES marketing_campaign_participants(id,campaign_id) ON DELETE RESTRICT
    )`);
    await q.query(`CREATE TABLE marketing_gift_lines (
      id SERIAL PRIMARY KEY,
      gift_id integer NOT NULL REFERENCES marketing_gifts(id) ON DELETE RESTRICT,
      product_id integer NOT NULL REFERENCES products(id) ON DELETE RESTRICT,
      warehouse_id integer NOT NULL REFERENCES warehouse_sites(id) ON DELETE RESTRICT,
      location_id integer NOT NULL,
      quantity integer NOT NULL CHECK (quantity BETWEEN 1 AND 1000),
      unit_cost_minor integer NOT NULL CHECK (unit_cost_minor BETWEEN 0 AND 1000000000),
      movement_id bigint UNIQUE REFERENCES warehouse_movements(id) ON DELETE RESTRICT,
      FOREIGN KEY(location_id,warehouse_id) REFERENCES warehouse_locations(id,warehouse_id) ON DELETE RESTRICT,
      UNIQUE(gift_id,product_id,location_id)
    )`);
    await q.query('CREATE INDEX IDX_marketing_gifts_campaign ON marketing_gifts(campaign_id,status)');
    await q.query('CREATE INDEX IDX_marketing_campaign_participants_creator ON marketing_campaign_participants(influencer_id)');
  }
  async down(q: QueryRunner) {
    const [row] = await q.query('SELECT count(*)::int AS count FROM marketing_gift_lines WHERE movement_id IS NOT NULL');
    if (row.count) throw new Error('Cannot revert marketing campaigns with recorded warehouse issues');
    await q.query('DROP TABLE marketing_gift_lines');
    await q.query('DROP TABLE marketing_gifts');
    await q.query('DROP TABLE marketing_campaign_participants');
    await q.query('DROP TABLE marketing_campaigns');
  }
}
