import { MigrationInterface, QueryRunner } from 'typeorm';

export class CreateCommerceB2bPricing1797552000004 implements MigrationInterface {
  name = 'CreateCommerceB2bPricing1797552000004';

  async up(q: QueryRunner): Promise<void> {
    // Match the list channel at the database boundary, not just in API queries.
    await q.query('ALTER TABLE price_lists ADD CONSTRAINT uq_price_lists_id_channel UNIQUE (id, channel)');
    await q.query(`
      ALTER TABLE product_prices
        ADD COLUMN list_channel VARCHAR(30) NOT NULL DEFAULT 'retail'
          CHECK (list_channel = 'retail'),
        ADD CONSTRAINT fk_product_prices_retail_list
          FOREIGN KEY (price_list_id, list_channel) REFERENCES price_lists (id, channel)
          ON DELETE RESTRICT
    `);
    await q.query(`
      CREATE TABLE product_b2b_prices (
        product_id INTEGER NOT NULL REFERENCES products(id) ON DELETE RESTRICT,
        price_list_id INTEGER NOT NULL,
        list_channel VARCHAR(30) NOT NULL DEFAULT 'wholesale' CHECK (list_channel = 'wholesale'),
        tier VARCHAR(20) NOT NULL CHECK (tier IN ('50_plus', '100_plus', 'bulk')),
        amount_minor INTEGER NOT NULL CHECK (amount_minor > 0),
        created_by_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
        updated_by_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
        created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
        updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
        PRIMARY KEY (product_id, price_list_id, tier),
        CONSTRAINT fk_product_b2b_prices_wholesale_list
          FOREIGN KEY (price_list_id, list_channel) REFERENCES price_lists (id, channel)
          ON DELETE RESTRICT
      )
    `);
    await q.query('CREATE INDEX idx_product_b2b_prices_list ON product_b2b_prices (price_list_id)');
    // Approved market configuration only; never copy legacy or retail prices.
    await q.query(`
      INSERT INTO price_lists (code, name, market_code, currency, minor_unit_exponent, channel, tax_treatment)
      VALUES ('EG-B2B-EGP', 'Egypt B2B (internal)', 'EG', 'EGP', 2, 'wholesale', 'inclusive')
    `);
  }

  async down(q: QueryRunner): Promise<void> {
    const [row] = await q.query('SELECT EXISTS (SELECT 1 FROM product_b2b_prices) AS has_prices');
    if (row.has_prices) {
      throw new Error('B2B prices exist; export and approve a rollback strategy first.');
    }
    await q.query('DROP TABLE product_b2b_prices');
    await q.query("DELETE FROM price_lists WHERE code = 'EG-B2B-EGP' AND channel = 'wholesale'");
    await q.query('ALTER TABLE product_prices DROP CONSTRAINT fk_product_prices_retail_list, DROP COLUMN list_channel');
    await q.query('ALTER TABLE price_lists DROP CONSTRAINT uq_price_lists_id_channel');
  }
}
