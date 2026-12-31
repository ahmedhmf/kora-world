import { MigrationInterface, QueryRunner } from 'typeorm';

export class CatalogBallRotations1797900012000 implements MigrationInterface {
  name='CatalogBallRotations1797900012000';
  async up(q:QueryRunner):Promise<void>{
    await q.query(`CREATE TABLE catalog_ball_rotations (
      id UUID PRIMARY KEY,
      listing_id INTEGER NOT NULL REFERENCES store_listings(id) ON DELETE CASCADE,
      product_id INTEGER,
      width INTEGER NOT NULL CHECK(width BETWEEN 64 AND 384),
      height INTEGER NOT NULL CHECK(height BETWEEN 64 AND 384),
      columns INTEGER NOT NULL CHECK(columns BETWEEN 1 AND 180),
      delays INTEGER[] NOT NULL CHECK(cardinality(delays) BETWEEN 2 AND 180 AND array_position(delays,NULL) IS NULL),
      data BYTEA NOT NULL CHECK(octet_length(data) BETWEEN 1 AND 8388608),
      poster BYTEA NOT NULL CHECK(octet_length(poster) BETWEEN 1 AND 524288),
      uploaded_by_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
      approved_by_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
      approved_at TIMESTAMPTZ,
      FOREIGN KEY(listing_id,product_id) REFERENCES store_listing_variants(listing_id,product_id) ON DELETE CASCADE
    )`);
    await q.query('CREATE UNIQUE INDEX uq_catalog_rotation_model ON catalog_ball_rotations(listing_id) WHERE product_id IS NULL');
    await q.query('CREATE UNIQUE INDEX uq_catalog_rotation_sku ON catalog_ball_rotations(listing_id,product_id) WHERE product_id IS NOT NULL');
  }
  async down(q:QueryRunner):Promise<void>{
    const [row]=await q.query('SELECT EXISTS(SELECT 1 FROM catalog_ball_rotations) AS occupied');
    if(row.occupied)throw new Error('Export catalog rotations before rolling back.');
    await q.query('DROP TABLE catalog_ball_rotations');
  }
}
