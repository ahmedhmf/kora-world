import { MigrationInterface, QueryRunner } from 'typeorm';

export class CreateCatalogMediaFiles1795800000005 implements MigrationInterface {
  name = 'CreateCatalogMediaFiles1795800000005';
  async up(q: QueryRunner): Promise<void> {
    await q.query(`
      CREATE TABLE catalog_media_files (
        media_id UUID PRIMARY KEY REFERENCES catalog_media(id) ON DELETE CASCADE,
        content_type VARCHAR(30) NOT NULL CHECK (content_type = 'image/webp'),
        width INTEGER NOT NULL CHECK (width BETWEEN 64 AND 2400),
        height INTEGER NOT NULL CHECK (height BETWEEN 64 AND 2400),
        data BYTEA NOT NULL CHECK (octet_length(data) BETWEEN 1 AND 4194304),
        uploaded_by_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
        approved_by_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
        approved_at TIMESTAMPTZ
      )
    `);
    // Old metadata-only records were not validated images and must not qualify.
    await q.query('UPDATE catalog_media SET approved=FALSE WHERE approved');
  }
  async down(q: QueryRunner): Promise<void> {
    const [row] = await q.query('SELECT EXISTS (SELECT 1 FROM catalog_media_files) AS occupied');
    if (row.occupied) throw new Error('Catalog images exist; approve an export and rollback strategy first.');
    await q.query('DROP TABLE catalog_media_files');
  }
}
