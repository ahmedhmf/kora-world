import {MigrationInterface,QueryRunner} from 'typeorm';
export class CommerceBundles1797900009000 implements MigrationInterface{
 async up(q:QueryRunner){await q.query(`
 CREATE TABLE commerce_bundles(
  id serial PRIMARY KEY,name_en varchar(120) NOT NULL,name_ar varchar(120) NOT NULL,
  description_en varchar(500) NOT NULL DEFAULT '',description_ar varchar(500) NOT NULL DEFAULT '',
  kind varchar(12) NOT NULL CHECK(kind IN ('fixed_price','percent')),value integer NOT NULL CHECK(value>0),
  enabled boolean NOT NULL DEFAULT false,revision integer NOT NULL DEFAULT 1,
  updated_by integer REFERENCES users(id) ON DELETE SET NULL,created_at timestamptz NOT NULL DEFAULT clock_timestamp(),updated_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  CHECK(kind<>'percent' OR value<=10000)
 );
 CREATE TABLE commerce_bundle_components(
  bundle_id integer NOT NULL REFERENCES commerce_bundles(id) ON DELETE RESTRICT,
  listing_id integer NOT NULL REFERENCES store_listings(id) ON DELETE RESTRICT,
  product_id integer NOT NULL REFERENCES products(id) ON DELETE RESTRICT,
  quantity integer NOT NULL CHECK(quantity BETWEEN 1 AND 20),
  PRIMARY KEY(bundle_id,product_id)
 );
 CREATE TABLE commerce_bundle_redemptions(
  order_id integer PRIMARY KEY REFERENCES commerce_orders(id) ON DELETE RESTRICT,
  bundle_id integer NOT NULL REFERENCES commerce_bundles(id) ON DELETE RESTRICT,
  revision integer NOT NULL,name_en varchar(120) NOT NULL,name_ar varchar(120) NOT NULL,
  sets integer NOT NULL CHECK(sets BETWEEN 1 AND 20),retail_minor integer NOT NULL CHECK(retail_minor>0),
  discount_minor integer NOT NULL CHECK(discount_minor>0 AND discount_minor<retail_minor),components jsonb NOT NULL,
  created_at timestamptz NOT NULL DEFAULT clock_timestamp()
 );
 CREATE INDEX commerce_bundle_redemptions_bundle ON commerce_bundle_redemptions(bundle_id);
 CREATE TABLE commerce_related_products(
  source_id integer NOT NULL REFERENCES store_listings(id) ON DELETE RESTRICT,
  target_id integer NOT NULL REFERENCES store_listings(id) ON DELETE RESTRICT,
  sort_order integer NOT NULL CHECK(sort_order BETWEEN 0 AND 1000),enabled boolean NOT NULL DEFAULT true,
  updated_by integer REFERENCES users(id) ON DELETE SET NULL,revision integer NOT NULL DEFAULT 1,
  PRIMARY KEY(source_id,target_id),CHECK(source_id<>target_id)
 );
 `);}
 async down(q:QueryRunner){const [r]=await q.query('SELECT EXISTS(SELECT 1 FROM commerce_bundles) OR EXISTS(SELECT 1 FROM commerce_related_products) AS used');if(r.used)throw Error('Cannot revert configured bundles or recommendations');await q.query('DROP TABLE commerce_related_products,commerce_bundle_redemptions,commerce_bundle_components,commerce_bundles');}
}
