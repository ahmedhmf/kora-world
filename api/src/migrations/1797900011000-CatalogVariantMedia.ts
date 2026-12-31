import { MigrationInterface, QueryRunner } from 'typeorm';

export class CatalogVariantMedia1797900011000 implements MigrationInterface {
  name = 'CatalogVariantMedia1797900011000';

  async up(q: QueryRunner): Promise<void> {
    await q.query('ALTER TABLE catalog_media ADD CONSTRAINT uq_catalog_media_listing_image UNIQUE(listing_id,id)');
    await q.query(`
      CREATE TABLE catalog_variant_media (
        listing_id INTEGER NOT NULL,
        product_id INTEGER NOT NULL,
        media_id UUID NOT NULL,
        PRIMARY KEY(listing_id,product_id,media_id),
        FOREIGN KEY(listing_id,product_id) REFERENCES store_listing_variants(listing_id,product_id) ON DELETE CASCADE,
        FOREIGN KEY(listing_id,media_id) REFERENCES catalog_media(listing_id,id) ON DELETE CASCADE
      )
    `);
    await q.query('CREATE INDEX idx_catalog_variant_media_image ON catalog_variant_media(listing_id,media_id)');
  }

  async down(q: QueryRunner): Promise<void> {
    const [row] = await q.query('SELECT EXISTS(SELECT 1 FROM catalog_variant_media) AS occupied');
    if (row.occupied) throw new Error('Variant image assignments exist; export them before rolling back.');
    await q.query('DROP TABLE catalog_variant_media');
    await q.query('ALTER TABLE catalog_media DROP CONSTRAINT uq_catalog_media_listing_image');
  }
}
