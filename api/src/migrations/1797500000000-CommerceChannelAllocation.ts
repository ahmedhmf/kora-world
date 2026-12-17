import { MigrationInterface, QueryRunner } from 'typeorm';

export class CommerceChannelAllocation1797500000000 implements MigrationInterface {
  async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      CREATE TABLE commerce_channel_allocation_revisions (
        product_id integer NOT NULL REFERENCES products(id) ON DELETE CASCADE,
        revision integer NOT NULL CHECK (revision > 0),
        online integer NOT NULL CHECK (online >= 0),
        b2b integer NOT NULL CHECK (b2b >= 0),
        retail integer NOT NULL CHECK (retail >= 0),
        buffer integer NOT NULL CHECK (buffer >= 0),
        updated_by_id integer REFERENCES users(id) ON DELETE SET NULL,
        updated_at timestamptz NOT NULL DEFAULT NOW(),
        PRIMARY KEY (product_id, revision)
      )
    `);
  }
  async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query('DROP TABLE commerce_channel_allocation_revisions');
  }
}
