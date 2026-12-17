import { MigrationInterface, QueryRunner } from 'typeorm';

export class CreateCommerceStoreListings1797552000006 implements MigrationInterface {
  name = 'CreateCommerceStoreListings1797552000006';
  async up(q: QueryRunner): Promise<void> {
    await q.query(`
      CREATE TABLE store_listings (
        id SERIAL PRIMARY KEY,
        group_id INTEGER UNIQUE REFERENCES product_groups(id) ON DELETE RESTRICT,
        product_id INTEGER UNIQUE REFERENCES products(id) ON DELETE RESTRICT,
        market_code VARCHAR(2) NOT NULL DEFAULT 'EG' CHECK (market_code = 'EG'),
        slug VARCHAR(120) CHECK (slug ~ '^[a-z0-9]+(-[a-z0-9]+)*$'),
        content JSONB NOT NULL DEFAULT '{}',
        category VARCHAR(30) CHECK (category IN ('football','handball','lifestyle')),
        featured BOOLEAN NOT NULL DEFAULT FALSE,
        sort_order INTEGER NOT NULL DEFAULT 0 CHECK (sort_order >= 0),
        packed_weight_g INTEGER CHECK (packed_weight_g > 0),
        packed_length_mm INTEGER CHECK (packed_length_mm > 0),
        packed_width_mm INTEGER CHECK (packed_width_mm > 0),
        packed_height_mm INTEGER CHECK (packed_height_mm > 0),
        state VARCHAR(20) NOT NULL DEFAULT 'draft' CHECK (state IN ('draft','published','archived')),
        revision INTEGER NOT NULL DEFAULT 1 CHECK (revision > 0),
        created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
        updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
        updated_by_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
        published_at TIMESTAMPTZ,
        published_by_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
        CHECK ((group_id IS NULL) <> (product_id IS NULL)),
        UNIQUE (market_code, slug)
      )
    `);
    await q.query(`
      CREATE TABLE store_listing_variants (
        listing_id INTEGER NOT NULL REFERENCES store_listings(id) ON DELETE RESTRICT,
        product_id INTEGER NOT NULL REFERENCES products(id) ON DELETE RESTRICT,
        PRIMARY KEY (listing_id, product_id)
      )
    `);
    // Metadata contract only. Step 1.4 must implement isolated asset storage,
    // validation and approval. No general ERP attachment path is accepted here.
    await q.query(`
      CREATE TABLE catalog_media (
        id UUID PRIMARY KEY,
        listing_id INTEGER NOT NULL REFERENCES store_listings(id) ON DELETE RESTRICT,
        approved BOOLEAN NOT NULL DEFAULT FALSE,
        is_primary BOOLEAN NOT NULL DEFAULT FALSE,
        position INTEGER NOT NULL DEFAULT 0 CHECK (position >= 0),
        alt_en VARCHAR(200) NOT NULL DEFAULT '',
        alt_ar VARCHAR(200) NOT NULL DEFAULT '',
        created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
        UNIQUE (listing_id, position)
      )
    `);
    await q.query('CREATE UNIQUE INDEX uq_catalog_media_primary ON catalog_media (listing_id) WHERE is_primary');
  }

  async down(q: QueryRunner): Promise<void> {
    const [row] = await q.query('SELECT EXISTS (SELECT 1 FROM store_listings) AS occupied');
    if (row.occupied) throw new Error('Store listings exist; approve an export and rollback strategy first.');
    await q.query('DROP TABLE catalog_media');
    await q.query('DROP TABLE store_listing_variants');
    await q.query('DROP TABLE store_listings');
  }
}
