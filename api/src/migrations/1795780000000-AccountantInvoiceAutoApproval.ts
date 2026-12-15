import { MigrationInterface, QueryRunner } from 'typeorm';

export class AccountantInvoiceAutoApproval1795780000000 implements MigrationInterface {
  name = 'AccountantInvoiceAutoApproval1795780000000';

  async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query('ALTER TABLE users ADD COLUMN auto_approve_invoices boolean NOT NULL DEFAULT false');
  }

  async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query('ALTER TABLE users DROP COLUMN auto_approve_invoices');
  }
}
