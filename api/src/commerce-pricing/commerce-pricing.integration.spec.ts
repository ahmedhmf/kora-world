import 'reflect-metadata';
import { randomUUID } from 'node:crypto';
import { DataSource, QueryRunner } from 'typeorm';
import { CreateCommerceRetailPricing1795800000001 } from '../migrations/1795800000001-CreateCommerceRetailPricing';
import { CommercePricingService } from './commerce-pricing.service';

const enabled = process.env.COMMERCE_PRICING_INTEGRATION_TEST === '1';

// Rehearse the actual migration in an isolated schema and roll back all changes.
// Never load .env or connect to a remote host.
(enabled ? describe : describe.skip)('Commerce pricing PostgreSQL migration rehearsal', () => {
  let db: DataSource;
  let runner: QueryRunner;
  let service: CommercePricingService;
  let listId: number;
  const migration = new CreateCommerceRetailPricing1795800000001();

  beforeAll(async () => {
    const host = process.env.DATABASE_HOST;
    if (process.env.DATABASE_NAME !== 'kora_test' ||
        !host || !['localhost', '127.0.0.1', '::1'].includes(host) ||
        !process.env.DATABASE_USER || !process.env.DATABASE_PASSWORD) {
      throw new Error('Explicit local kora_test connection required; refusing unsafe database target');
    }
    db = new DataSource({
      type: 'postgres', host, port: Number(process.env.DATABASE_PORT ?? 5432),
      database: 'kora_test', username: process.env.DATABASE_USER,
      password: process.env.DATABASE_PASSWORD, entities: [], synchronize: false,
      migrationsRun: false,
    });
    await db.initialize();
    runner = db.createQueryRunner();
    await runner.connect();
    const [target] = await runner.query('SELECT current_database() AS db');
    if (target.db !== 'kora_test') throw new Error('Unsafe database target');
    await runner.startTransaction();
    const schema = 'commerce_test_' + randomUUID().replace(/-/g, '');
    await runner.query('CREATE SCHEMA ' + schema);
    await runner.query('SET LOCAL search_path TO ' + schema);
    // Minimal copies of the existing PK and legacy money columns, not real ERP records.
    await runner.query(`CREATE TABLE products (
      id INTEGER PRIMARY KEY, is_active BOOLEAN NOT NULL DEFAULT TRUE,
      unit_price NUMERIC(10,2), currency VARCHAR(10),
      landing_price NUMERIC(10,2), one_pc_price NUMERIC(10,2), bulk_price NUMERIC(10,2)
    )`);
    await runner.query('CREATE TABLE users (id INTEGER PRIMARY KEY)');
    await runner.query("INSERT INTO products VALUES (1, TRUE, 12.50, 'USD', 15, 3199, 2500), (2, TRUE, 8, 'USD', NULL, NULL, NULL)");
    await runner.query('INSERT INTO users VALUES (7), (8)');
    await migration.up(runner);
    const [list] = await runner.query('SELECT id FROM price_lists');
    listId = list.id;
    // Keep service operations on this transaction's isolated schema.
    service = new CommercePricingService({
      query: (sql: string, values?: unknown[]) => runner.query(sql, values),
      transaction: async (work: (manager: QueryRunner['manager']) => Promise<unknown>) => work(runner.manager),
    } as unknown as DataSource);
  }, 30000);

  afterAll(async () => {
    try {
      if (runner?.isTransactionActive) await runner.rollbackTransaction();
      if (runner && !runner.isReleased) await runner.release();
    } finally {
      if (db?.isInitialized) await db.destroy();
    }
  }, 30000);

  // PostgreSQL invalidates a transaction on SQL errors; savepoints keep the rehearsal isolated.
  async function rejectedSql(sql: string, params: unknown[], code: string) {
    await runner.query('SAVEPOINT expected_rejection');
    try {
      await expect(runner.query(sql, params)).rejects.toMatchObject({ driverError: { code } });
    } finally {
      await runner.query('ROLLBACK TO SAVEPOINT expected_rejection');
      await runner.query('RELEASE SAVEPOINT expected_rejection');
    }
  }

  it('creates only the market list, persists a retail price separately, and enforces constraints', async () => {
    expect(await runner.query('SELECT * FROM product_prices')).toEqual([]);
    expect(await service.list(1)).toEqual([
      expect.objectContaining({ priceListId: listId, currency: 'EGP', taxTreatment: 'inclusive', amountMinor: null, priceReady: false }),
    ]);
    const before = await runner.query('SELECT * FROM products ORDER BY id');
    expect(await service.set(1, listId, { amountMinor: 319900 }, 7)).toMatchObject({
      currency: 'EGP', amountMinor: 319900, priceReady: true,
    });
    expect(await service.list(1)).toEqual([expect.objectContaining({ amountMinor: 319900 })]);
    await service.set(1, listId, { amountMinor: 299900 }, 8);
    expect(await runner.query('SELECT amount_minor, created_by_id, updated_by_id FROM product_prices')).toEqual([
      { amount_minor: 299900, created_by_id: 7, updated_by_id: 8 },
    ]);
    expect(await runner.query('SELECT * FROM products ORDER BY id')).toEqual(before);
    expect(await service.list(2)).toEqual([expect.objectContaining({ amountMinor: null, priceReady: false })]);
    const insert = 'INSERT INTO product_prices (product_id, price_list_id, amount_minor) VALUES ($1,$2,$3)';
    await rejectedSql(insert, [1, listId, 10], '23505');
    await rejectedSql(insert, [2, listId, 0], '23514');
    await rejectedSql(insert, [999, listId, 10], '23503');
    await rejectedSql(insert, [2, 999, 10], '23503');
    await runner.query('UPDATE products SET is_active = FALSE WHERE id = 1');
    expect(await service.list(1)).toEqual([expect.objectContaining({ amountMinor: 299900, priceReady: false })]);
    await expect(migration.down(runner)).rejects.toThrow('Retail prices exist');
    await runner.query('DELETE FROM product_prices');
    await migration.down(runner);
    expect(await runner.query("SELECT to_regclass('product_prices') AS table_name")).toEqual([{ table_name: null }]);
  });
});
