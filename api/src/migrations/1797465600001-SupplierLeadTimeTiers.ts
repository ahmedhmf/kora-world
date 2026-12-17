import { MigrationInterface, QueryRunner } from 'typeorm';

export class SupplierLeadTimeTiers1797465600001 implements MigrationInterface {
  name = 'SupplierLeadTimeTiers1797465600001';
  async up(q: QueryRunner): Promise<void> {
    await q.query(`ALTER TABLE "suppliers" ADD COLUMN IF NOT EXISTS "lead_time_tiers" jsonb NOT NULL DEFAULT '[]'::jsonb`);
    await q.query(`ALTER TABLE "purchase_orders" ADD COLUMN IF NOT EXISTS "production_lead_time_days" integer`);
  }
  async down(q: QueryRunner): Promise<void> {
    await q.query(`ALTER TABLE "purchase_orders" DROP COLUMN IF EXISTS "production_lead_time_days"`);
    await q.query(`ALTER TABLE "suppliers" DROP COLUMN IF EXISTS "lead_time_tiers"`);
  }
}
