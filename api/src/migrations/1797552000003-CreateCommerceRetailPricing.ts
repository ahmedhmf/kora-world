import { MigrationInterface, QueryRunner } from 'typeorm';

export class CreateCommerceRetailPricing1797552000003 implements MigrationInterface {
  name = 'CreateCommerceRetailPricing1797552000003';

  async up(q: QueryRunner): Promise<void> {
    await q.query(`
      CREATE TABLE price_lists (
        id SERIAL PRIMARY KEY,
        code VARCHAR(40) NOT NULL UNIQUE,
        name VARCHAR(150) NOT NULL,
        market_code VARCHAR(2) NOT NULL CHECK (market_code ~ '^[A-Z]{2}$'),
        currency VARCHAR(3) NOT NULL CHECK (currency ~ '^[A-Z]{3}$'),
        minor_unit_exponent SMALLINT NOT NULL CHECK (minor_unit_exponent BETWEEN 0 AND 3),
        channel VARCHAR(30) NOT NULL CHECK (channel IN ('retail', 'wholesale')),
        tax_treatment VARCHAR(20) NOT NULL CHECK (tax_treatment IN ('inclusive', 'exclusive', 'unconfirmed')),
        is_active BOOLEAN NOT NULL DEFAULT TRUE,
        created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
        updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
      )
    `);
    await q.query(`
      CREATE UNIQUE INDEX uq_active_price_list_market_currency_channel
      ON price_lists (market_code, currency, channel) WHERE is_active
    `);
    await q.query(`
      CREATE TABLE product_prices (
        product_id INTEGER NOT NULL REFERENCES products(id) ON DELETE RESTRICT,
        price_list_id INTEGER NOT NULL REFERENCES price_lists(id) ON DELETE RESTRICT,
        amount_minor INTEGER NOT NULL CHECK (amount_minor > 0),
        created_by_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
        updated_by_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
        created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
        updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
        PRIMARY KEY (product_id, price_list_id)
      )
    `);
    await q.query('CREATE INDEX idx_product_prices_list ON product_prices (price_list_id)');
    // Approved market configuration only; never copy legacy amounts.
    await q.query(`
      INSERT INTO price_lists (code, name, market_code, currency, minor_unit_exponent, channel, tax_treatment)
      VALUES ('EG-RETAIL-EGP', 'Egypt retail', 'EG', 'EGP', 2, 'retail', 'inclusive')
    `);
  }

  async down(q: QueryRunner): Promise<void> {
    // Refuse to destroy real configured prices during a rollback.
    const [row] = await q.query('SELECT EXISTS (SELECT 1 FROM product_prices) AS has_prices');
    if (row.has_prices) {
      throw new Error('Retail prices exist; export and approve a rollback strategy first.');
    }
    await q.query('DROP TABLE product_prices');
    await q.query('DROP TABLE price_lists');
  }
}
