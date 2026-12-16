import { MigrationInterface, QueryRunner } from 'typeorm';

export class RemoveSupplierShippingRate1797465600000 implements MigrationInterface {
  name = 'RemoveSupplierShippingRate1797465600000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query('ALTER TABLE "suppliers" DROP COLUMN IF EXISTS "shipping_rate_per_kg"');
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query('ALTER TABLE "suppliers" ADD COLUMN "shipping_rate_per_kg" numeric(10,2) NOT NULL DEFAULT 0');
  }
}
