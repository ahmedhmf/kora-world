import { MigrationInterface, QueryRunner } from 'typeorm';

export class MarketingAffiliates1797800004000 implements MigrationInterface {
  async up(q:QueryRunner){
    await q.query(`
      CREATE TABLE marketing_affiliate_codes (
        id serial PRIMARY KEY, participant_id integer NOT NULL UNIQUE REFERENCES marketing_campaign_participants(id) ON DELETE RESTRICT,
        code varchar(24) NOT NULL UNIQUE CHECK(code ~ '^[A-Z0-9][A-Z0-9-]{2,23}$'),
        discount_bps integer NOT NULL CHECK(discount_bps BETWEEN 0 AND 5000),
        commission_bps integer NOT NULL CHECK(commission_bps BETWEEN 0 AND 5000),
        enabled boolean NOT NULL DEFAULT false,
        created_by integer REFERENCES users(id) ON DELETE SET NULL, created_at timestamptz NOT NULL DEFAULT now(),
        updated_at timestamptz NOT NULL DEFAULT now(), revision integer NOT NULL DEFAULT 1
      );
      DO $$ DECLARE c record; BEGIN
        FOR c IN SELECT conname FROM pg_constraint WHERE conrelid='commerce_orders'::regclass AND contype='c'
          AND pg_get_constraintdef(oid) LIKE '%total_minor%' AND pg_get_constraintdef(oid) LIKE '%subtotal_minor%' AND pg_get_constraintdef(oid) LIKE '%shipping_minor%'
        LOOP EXECUTE format('ALTER TABLE commerce_orders DROP CONSTRAINT %I',c.conname); END LOOP;
      END $$;
      ALTER TABLE commerce_orders ADD COLUMN discount_minor integer NOT NULL DEFAULT 0 CHECK(discount_minor>=0 AND discount_minor<subtotal_minor),
        ADD CONSTRAINT commerce_order_discount_total CHECK(total_minor=subtotal_minor-discount_minor+shipping_minor);
      CREATE TABLE marketing_affiliate_orders (
        order_id integer PRIMARY KEY REFERENCES commerce_orders(id) ON DELETE RESTRICT,
        affiliate_id integer NOT NULL REFERENCES marketing_affiliate_codes(id) ON DELETE RESTRICT,
        code varchar(24) NOT NULL, discount_bps integer NOT NULL CHECK(discount_bps BETWEEN 0 AND 5000),
        commission_bps integer NOT NULL CHECK(commission_bps BETWEEN 0 AND 5000),
        discount_minor integer NOT NULL CHECK(discount_minor>=0),
        commission_minor integer NOT NULL CHECK(commission_minor>=0),
        direct_cost_minor integer CHECK(direct_cost_minor BETWEEN 0 AND 2147483647),
        cost_updated_by integer REFERENCES users(id) ON DELETE SET NULL, cost_updated_at timestamptz,
        created_at timestamptz NOT NULL DEFAULT now()
      );
      CREATE INDEX marketing_affiliate_orders_code_idx ON marketing_affiliate_orders(affiliate_id,order_id DESC);
    `);
  }
  async down(q:QueryRunner){
    const [r]=await q.query('SELECT EXISTS(SELECT 1 FROM marketing_affiliate_orders) AS used');
    if(r.used)throw new Error('Cannot revert affiliate attribution after recorded orders');
    await q.query(`DROP TABLE marketing_affiliate_orders; DROP TABLE marketing_affiliate_codes;
      ALTER TABLE commerce_orders DROP CONSTRAINT commerce_order_discount_total,DROP COLUMN discount_minor;
      ALTER TABLE commerce_orders ADD CHECK(total_minor=subtotal_minor+shipping_minor);`);
  }
}
