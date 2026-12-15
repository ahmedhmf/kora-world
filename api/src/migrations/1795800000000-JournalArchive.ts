import { MigrationInterface, QueryRunner } from 'typeorm';

export class JournalArchive1795800000000 implements MigrationInterface {
  name = 'JournalArchive1795800000000';
  async up(q: QueryRunner): Promise<void> {
    await q.query('ALTER TABLE journal_entries ADD COLUMN archived_at timestamptz, ADD COLUMN archived_by_id integer');
  }
  async down(q: QueryRunner): Promise<void> {
    await q.query('ALTER TABLE journal_entries DROP COLUMN archived_at, DROP COLUMN archived_by_id');
  }
}
