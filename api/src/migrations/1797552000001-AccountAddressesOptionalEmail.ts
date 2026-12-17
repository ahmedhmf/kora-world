import { MigrationInterface, QueryRunner } from 'typeorm';

export class AccountAddressesOptionalEmail1797552000001 implements MigrationInterface {
  name = 'AccountAddressesOptionalEmail1797552000001';

  async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`ALTER TABLE "accounts" ADD COLUMN IF NOT EXISTS "addresses" jsonb NOT NULL DEFAULT '[]'::jsonb`);
    await queryRunner.query(`ALTER TABLE "accounts" ALTER COLUMN "primary_contact_email" DROP NOT NULL`);
    await queryRunner.query(`
      UPDATE "accounts" SET "addresses" =
        CASE WHEN NULLIF(TRIM(COALESCE("billing_street", '') || COALESCE("billing_city", '') || COALESCE("billing_country", '')), '') IS NULL
          THEN '[]'::jsonb
          ELSE jsonb_build_array(jsonb_build_object(
            'type', 'head_office', 'label', 'Head Office', 'street', COALESCE("billing_street", ''),
            'city', COALESCE("billing_city", ''), 'zip', COALESCE("billing_zip", ''),
            'country', COALESCE("billing_country", ''), 'isPrimary', true
          )) END
      WHERE "addresses" = '[]'::jsonb
    `);
  }

  async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`UPDATE "accounts" SET "primary_contact_email" = '' WHERE "primary_contact_email" IS NULL`);
    await queryRunner.query(`ALTER TABLE "accounts" ALTER COLUMN "primary_contact_email" SET NOT NULL`);
    await queryRunner.query(`ALTER TABLE "accounts" DROP COLUMN IF EXISTS "addresses"`);
  }
}
