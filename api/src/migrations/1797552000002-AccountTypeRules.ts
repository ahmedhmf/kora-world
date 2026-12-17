import { MigrationInterface, QueryRunner } from 'typeorm';

export class AccountTypeRules1797552000002 implements MigrationInterface {
  name = 'AccountTypeRules1797552000002';

  async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      UPDATE "accounts" SET "customer_type" = CASE "customer_type"
        WHEN 'Retailer' THEN 'Shop'
        WHEN 'Sports Club' THEN 'Club'
        WHEN 'School / Academy' THEN 'Academy'
        WHEN 'Corporate' THEN 'Company'
        ELSE "customer_type" END
      WHERE "customer_type" IN ('Retailer', 'Sports Club', 'School / Academy', 'Corporate')
    `);
    await queryRunner.query(`
      UPDATE "accounts" SET
        "payment_model" = NULL,
        "consignment_pricing_method" = NULL,
        "consignment_share_percent" = NULL,
        "settlement_due_day" = NULL
      WHERE "customer_type" <> 'Distributor' AND "payment_model" = 'Consignment'
    `);
  }

  async down(queryRunner: QueryRunner): Promise<void> {
    // The original account types and payment arrangements cannot be reconstructed reliably.
  }
}
