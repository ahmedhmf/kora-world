import {MigrationInterface,QueryRunner} from 'typeorm';
export class CommercePromotions1797900002000 implements MigrationInterface {
 async up(q:QueryRunner){
  await q.query(`
    CREATE TABLE commerce_promotions(
      id serial PRIMARY KEY, name varchar(120) NOT NULL, code varchar(24) UNIQUE CHECK(code ~ '^[A-Z0-9][A-Z0-9-]{2,23}$'),
      kind varchar(20) NOT NULL CHECK(kind IN ('percent','fixed','free_shipping')),
      value integer NOT NULL CHECK(value>=0 AND (kind<>'percent' OR value BETWEEN 1 AND 10000) AND (kind<>'fixed' OR value>0) AND (kind<>'free_shipping' OR value=0)),
      min_subtotal_minor integer NOT NULL DEFAULT 0 CHECK(min_subtotal_minor>=0), max_discount_minor integer CHECK(max_discount_minor>0),
      scope varchar(12) NOT NULL CHECK(scope IN ('all','category','listing','sku')), category varchar(12), listing_slug varchar(120), sku_ids integer[] NOT NULL DEFAULT '{}',
      starts_at timestamptz NOT NULL, ends_at timestamptz NOT NULL CHECK(ends_at>starts_at),
      max_uses integer CHECK(max_uses>0), per_phone integer CHECK(per_phone>0), enabled boolean NOT NULL DEFAULT false,
      campaign_id integer REFERENCES marketing_campaigns(id) ON DELETE RESTRICT,
      revision integer NOT NULL DEFAULT 1, updated_at timestamptz NOT NULL DEFAULT clock_timestamp(), updated_by integer REFERENCES users(id) ON DELETE SET NULL,
      CHECK((scope='all' AND category IS NULL AND listing_slug IS NULL AND cardinality(sku_ids)=0) OR
      (scope='category' AND category IS NOT NULL AND category IN ('football','handball','lifestyle') AND listing_slug IS NULL AND cardinality(sku_ids)=0) OR
      (scope='listing' AND category IS NULL AND listing_slug IS NOT NULL AND cardinality(sku_ids)=0) OR
      (scope='sku' AND category IS NULL AND listing_slug IS NULL AND cardinality(sku_ids)>0)),
      CHECK(kind<>'free_shipping' OR max_discount_minor IS NULL),
      CHECK(code IS NOT NULL OR per_phone IS NULL)
    );
    CREATE TABLE commerce_promotion_redemptions(
      order_id integer PRIMARY KEY REFERENCES commerce_orders(id) ON DELETE RESTRICT,
      promotion_id integer NOT NULL REFERENCES commerce_promotions(id) ON DELETE RESTRICT,
      revision integer NOT NULL, code varchar(24), name varchar(120) NOT NULL, campaign_id integer REFERENCES marketing_campaigns(id) ON DELETE RESTRICT,
      discount_minor integer NOT NULL CHECK(discount_minor>=0), shipping_discount_minor integer NOT NULL CHECK(shipping_discount_minor>=0),
      created_at timestamptz NOT NULL DEFAULT clock_timestamp()
    );
    CREATE INDEX commerce_promotion_redemptions_idx ON commerce_promotion_redemptions(promotion_id);
  `);
 }
 async down(q:QueryRunner){
  const [r]=await q.query('SELECT (EXISTS(SELECT 1 FROM commerce_promotion_redemptions) OR EXISTS(SELECT 1 FROM commerce_promotions)) AS used');
  if(r.used)throw new Error('Cannot revert promotions after use');
  await q.query('DROP TABLE commerce_promotion_redemptions; DROP TABLE commerce_promotions');
 }
}
