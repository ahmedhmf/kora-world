import { MigrationInterface, QueryRunner } from 'typeorm';

export class AddingSupplierStatus1795800000002 implements MigrationInterface {
  name = 'AddingSupplierStatus1795800000002';
  async up(q: QueryRunner): Promise<void> {
    await q.query(`
      ALTER TABLE suppliers
ADD COLUMN relationship_status VARCHAR(30)
NOT NULL DEFAULT 'TRIAL';

ALTER TABLE suppliers
ADD CONSTRAINT chk_supplier_relationship_status
CHECK (
  relationship_status IN (
    'TRIAL',
    'ACTIVE',
    'REJECTED'
  )
);
    `);
  }
  async down(q: QueryRunner): Promise<void> {
    await q.query(`ALTER TABLE suppliers
DROP CONSTRAINT chk_supplier_relationship_status;
ALTER TABLE suppliers
DROP COLUMN relationship_status;`);
  }
}
