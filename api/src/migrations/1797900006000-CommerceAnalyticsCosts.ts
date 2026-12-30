import { MigrationInterface, QueryRunner } from 'typeorm';

export class CommerceAnalyticsCosts1797900006000 implements MigrationInterface {
  async up(q: QueryRunner) {
    await q.query(`
      CREATE TABLE commerce_analytics_settings (
        id integer PRIMARY KEY CHECK(id=1), packaging_minor integer CHECK(packaging_minor>=0),
        shipping_minor integer CHECK(shipping_minor>=0), revision integer NOT NULL DEFAULT 1,
        updated_at timestamptz NOT NULL DEFAULT clock_timestamp(), updated_by_id integer REFERENCES users(id) ON DELETE SET NULL
      );
      INSERT INTO commerce_analytics_settings(id) VALUES(1);
      CREATE INDEX commerce_orders_analytics_created ON commerce_orders(created_at);
      CREATE INDEX commerce_payments_analytics_recorded ON commerce_payment_transactions(recorded_at);
      CREATE INDEX commerce_order_lines_analytics_product ON commerce_order_lines(product_id);
      CREATE TABLE commerce_analytics_unit_costs (
        product_id integer PRIMARY KEY REFERENCES products(id) ON DELETE RESTRICT,
        amount_minor integer NOT NULL CHECK(amount_minor>=0), source_note varchar(240) NOT NULL,
        updated_at timestamptz NOT NULL DEFAULT clock_timestamp(), updated_by_id integer REFERENCES users(id) ON DELETE SET NULL
      );
    `);
  }
  async down(q: QueryRunner) {
    const [row] = await q.query('SELECT EXISTS(SELECT 1 FROM commerce_analytics_unit_costs) OR EXISTS(SELECT 1 FROM commerce_analytics_settings WHERE revision<>1) AS used');
    if(row.used) throw new Error('Cannot revert analytics costs after configuration');
    await q.query('DROP TABLE commerce_analytics_unit_costs, commerce_analytics_settings; DROP INDEX commerce_orders_analytics_created, commerce_payments_analytics_recorded, commerce_order_lines_analytics_product');
  }
}
