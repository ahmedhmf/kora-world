import { MigrationInterface, QueryRunner } from 'typeorm';
export class GranularAccountantPermissions1795790000000 implements MigrationInterface {
  name = 'GranularAccountantPermissions1795790000000';
  async up(q: QueryRunner): Promise<void> {
    await q.query("ALTER TABLE users ADD COLUMN permissions jsonb NOT NULL DEFAULT '{}'::jsonb");
  }
  async down(q: QueryRunner): Promise<void> {
    await q.query('ALTER TABLE users DROP COLUMN permissions');
  }
}
