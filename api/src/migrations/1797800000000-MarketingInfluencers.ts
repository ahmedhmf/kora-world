import { MigrationInterface, QueryRunner } from 'typeorm';

export class MarketingInfluencers1797800000000 implements MigrationInterface {
  name = 'MarketingInfluencers1797800000000';

  async up(q: QueryRunner): Promise<void> {
    await q.query(`CREATE TABLE marketing_influencers (
      id SERIAL PRIMARY KEY,
      name varchar(150) NOT NULL,
      country varchar(2) NOT NULL CHECK (country ~ '^[A-Z]{2}$'),
      city varchar(100),
      category varchar(100),
      business_email varchar(254),
      notes text,
      status varchar(32) NOT NULL DEFAULT 'discovered'
        CHECK (status IN ('discovered','approved','contacted','negotiating','accepted','product_sent','content_published','active_partner','rejected')),
      created_at timestamptz NOT NULL DEFAULT now(),
      updated_at timestamptz NOT NULL DEFAULT now()
    )`);
    await q.query('CREATE INDEX "IDX_marketing_influencers_status" ON marketing_influencers (status)');
    await q.query('CREATE INDEX "IDX_marketing_influencers_country" ON marketing_influencers (country)');
    await q.query(`CREATE TABLE marketing_influencer_profiles (
      id SERIAL PRIMARY KEY,
      influencer_id integer NOT NULL REFERENCES marketing_influencers(id) ON DELETE CASCADE,
      platform varchar(20) NOT NULL CHECK (platform IN ('instagram','tiktok','youtube','facebook','other')),
      username varchar(150) NOT NULL CHECK (username = lower(username) AND length(username) > 0),
      profile_url varchar(2048) NOT NULL,
      followers integer CHECK (followers >= 0),
      source_url varchar(2048),
      verified_at timestamptz CHECK (verified_at IS NULL OR source_url IS NOT NULL)
    )`);
    await q.query('CREATE UNIQUE INDEX "UQ_marketing_platform_username" ON marketing_influencer_profiles (platform, username)');
    await q.query('CREATE INDEX "IDX_marketing_profiles_influencer" ON marketing_influencer_profiles (influencer_id)');
  }

  async down(q: QueryRunner): Promise<void> {
    await q.query('DROP TABLE marketing_influencer_profiles');
    await q.query('DROP TABLE marketing_influencers');
  }
}
