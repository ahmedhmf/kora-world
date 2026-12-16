import { MigrationInterface, QueryRunner } from 'typeorm';

export class AccountMultipleContacts1797552000000 implements MigrationInterface {
  name = 'AccountMultipleContacts1797552000000';

  async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`ALTER TABLE "accounts" ADD COLUMN IF NOT EXISTS "contacts" jsonb NOT NULL DEFAULT '[]'::jsonb`);
    await queryRunner.query(`
      UPDATE "accounts"
      SET "contacts" = jsonb_build_array(jsonb_build_object(
        'name', "primary_contact_name",
        'email', "primary_contact_email",
        'phone', COALESCE("primary_contact_phone", ''),
        'jobTitle', '',
        'isPrimary', true
      ))
      WHERE "contacts" = '[]'::jsonb
    `);
  }

  async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`ALTER TABLE "accounts" DROP COLUMN IF EXISTS "contacts"`);
  }
}
