import { MigrationInterface, QueryRunner } from 'typeorm';

export class CreateCommerceProductGroups1795800000003 implements MigrationInterface {
  name = 'CreateCommerceProductGroups1795800000003';

  async up(q: QueryRunner): Promise<void> {
    await q.query(`
      CREATE TABLE product_groups (
        id SERIAL PRIMARY KEY,
        name VARCHAR(150) NOT NULL CHECK (btrim(regexp_replace(name, '[[:space:]]+', ' ', 'g')) <> ''),
        created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
        updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
      )
    `);
    await q.query(`
      CREATE UNIQUE INDEX uq_product_groups_name ON product_groups
      (lower(btrim(regexp_replace(name, '[[:space:]]+', ' ', 'g'))))
    `);
    await q.query(`
      CREATE TABLE product_group_variants (
        product_id INTEGER PRIMARY KEY REFERENCES products(id) ON DELETE RESTRICT,
        group_id INTEGER NOT NULL REFERENCES product_groups(id) ON DELETE RESTRICT,
        size_label VARCHAR(40) CHECK (size_label IS NULL OR btrim(regexp_replace(size_label, '[[:space:]]+', ' ', 'g')) <> ''),
        color_label VARCHAR(80) CHECK (color_label IS NULL OR btrim(regexp_replace(color_label, '[[:space:]]+', ' ', 'g')) <> ''),
        created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
        updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
      )
    `);
    await q.query(`
      CREATE UNIQUE INDEX uq_product_group_variant_options ON product_group_variants (
        group_id,
        lower(btrim(regexp_replace(coalesce(size_label, ''), '[[:space:]]+', ' ', 'g'))),
        lower(btrim(regexp_replace(coalesce(color_label, ''), '[[:space:]]+', ' ', 'g')))
      )
    `);
  }

  async down(q: QueryRunner): Promise<void> {
    const [row] = await q.query('SELECT EXISTS (SELECT 1 FROM product_groups) AS has_groups');
    if (row.has_groups) throw new Error('Product groups exist; export and approve a rollback strategy first.');
    await q.query('DROP TABLE product_group_variants');
    await q.query('DROP TABLE product_groups');
  }
}
