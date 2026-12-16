import 'reflect-metadata';
import { randomUUID } from 'node:crypto';
import { DataSource, QueryRunner } from 'typeorm';
import { CreateCommerceProductGroups1795800000003 } from '../migrations/1795800000003-CreateCommerceProductGroups';
import { CreateCommerceRetailPricing1795800000001 } from '../migrations/1795800000001-CreateCommerceRetailPricing';
import { CreateCommerceB2bPricing1795800000002 } from '../migrations/1795800000002-CreateCommerceB2bPricing';
import { CommerceGroupsService } from './commerce-groups.service';

const enabled = process.env.COMMERCE_PRICING_INTEGRATION_TEST === '1';

(enabled ? describe : describe.skip)('Commerce product groups PostgreSQL rehearsal', () => {
  let db: DataSource;
  let runner: QueryRunner;
  let service: CommerceGroupsService;
  const migration = new CreateCommerceProductGroups1795800000003();

  beforeAll(async () => {
    const host = process.env.DATABASE_HOST;
    if (process.env.DATABASE_NAME !== 'kora_test' ||
        !host || !['localhost', '127.0.0.1', '::1'].includes(host) ||
        !process.env.DATABASE_USER || !process.env.DATABASE_PASSWORD)
      throw new Error('Explicit local kora_test connection required; refusing unsafe database target');
    db = new DataSource({
      type: 'postgres', host, port: Number(process.env.DATABASE_PORT ?? 5432),
      database: 'kora_test', username: process.env.DATABASE_USER, password: process.env.DATABASE_PASSWORD,
      entities: [], synchronize: false, migrationsRun: false,
    });
    await db.initialize();
    runner = db.createQueryRunner();
    await runner.connect();
    const [target] = await runner.query('SELECT current_database() AS db');
    if (target.db !== 'kora_test') throw new Error('Unsafe database target');
    await runner.startTransaction();
    const schema = 'commerce_groups_test_' + randomUUID().replace(/-/g, '');
    await runner.query('CREATE SCHEMA ' + schema);
    await runner.query('SET LOCAL search_path TO ' + schema);
    await runner.query(`CREATE TABLE products (
      id INTEGER PRIMARY KEY, article_number VARCHAR(100) NOT NULL, name VARCHAR(150) NOT NULL,
      size VARCHAR(20), category VARCHAR(20), is_active BOOLEAN NOT NULL DEFAULT TRUE,
      supplier_id INTEGER, unit_price NUMERIC(10,2), currency VARCHAR(10)
    )`);
    await runner.query('CREATE TABLE users (id INTEGER PRIMARY KEY)');
    await runner.query(`INSERT INTO products VALUES
      (1,'SAMPLE-D5','Sample Derby 5','5','football',TRUE,1,12,'USD'),
      (2,'SAMPLE-D4','Sample Derby 4','4','football',TRUE,1,10,'USD'),
      (3,'SAMPLE-D5B','Sample Derby 5 blue','5','football',TRUE,1,12,'USD'),
      (4,'SAMPLE-INACTIVE','Sample inactive',NULL,'football',FALSE,1,10,'USD')`);
    await runner.query('CREATE TABLE warehouse_stock (product_id INTEGER PRIMARY KEY REFERENCES products(id), quantity INTEGER NOT NULL)');
    await runner.query('INSERT INTO warehouse_stock VALUES (1, 24), (2, 12)');
    await new CreateCommerceRetailPricing1795800000001().up(runner);
    await new CreateCommerceB2bPricing1795800000002().up(runner);
    await runner.query("INSERT INTO product_prices (product_id,price_list_id,amount_minor) SELECT 1,id,319900 FROM price_lists WHERE channel='retail'");
    await runner.query("INSERT INTO product_prices (product_id,price_list_id,amount_minor) SELECT 2,id,299900 FROM price_lists WHERE channel='retail'");
    await runner.query("INSERT INTO product_b2b_prices (product_id,price_list_id,tier,amount_minor) SELECT 1,id,'bulk',210000 FROM price_lists WHERE channel='wholesale'");
    await migration.up(runner);
    service = new CommerceGroupsService({
      query: (sql: string, values?: unknown[]) => runner.query(sql, values),
      transaction: async (work: (manager: QueryRunner['manager']) => Promise<unknown>) => {
        await runner.query('SAVEPOINT service_operation');
        try {
          const result = await work(runner.manager);
          await runner.query('RELEASE SAVEPOINT service_operation');
          return result;
        } catch (error) {
          await runner.query('ROLLBACK TO SAVEPOINT service_operation');
          await runner.query('RELEASE SAVEPOINT service_operation');
          throw error;
        }
      },
    } as unknown as DataSource);
  }, 30000);

  afterAll(async () => {
    try {
      if (runner?.isTransactionActive) await runner.rollbackTransaction();
      if (runner && !runner.isReleased) await runner.release();
    } finally { if (db?.isInitialized) await db.destroy(); }
  }, 30000);

  async function snapshot() {
    return Promise.all(['products', 'warehouse_stock', 'product_prices', 'product_b2b_prices'].map(
      table => runner.query('SELECT * FROM ' + table + ' ORDER BY ' + (table === 'products' ? 'id' : 'product_id')),
    ));
  }

  it('groups, moves and detaches real SKU links while preserving price and inventory records', async () => {
    const before = await snapshot();
    expect(await service.list()).toEqual([]);
    expect(await service.forProduct(1)).toBeNull();
    const g = await service.create({ name: 'Sample Derby' });
    const h = await service.create({ name: 'Sample Group B' });
    await service.setVariant(g.id, 1, { expectedGroupId: null, colorLabel: 'Red White' });
    await service.setVariant(g.id, 2, { expectedGroupId: null, colorLabel: 'Red White' });
    expect((await service.detail(g.id)).variants).toEqual([
      expect.objectContaining({ productId: 2, sizeLabel: '4', articleNumber: 'SAMPLE-D4' }),
      expect.objectContaining({ productId: 1, sizeLabel: '5', articleNumber: 'SAMPLE-D5' }),
    ]);
    await expect(service.setVariant(g.id, 3, { expectedGroupId: null, colorLabel: ' red  WHITE ' })).rejects.toThrow('size and color');
    await service.setVariant(g.id, 3, { expectedGroupId: null, colorLabel: 'Blue' });
    await expect(service.setVariant(h.id, 1, { expectedGroupId: null })).rejects.toThrow('group changed');
    await service.setVariant(h.id, 1, { expectedGroupId: g.id });
    expect(await service.forProduct(1)).toMatchObject({ groupId: h.id, sizeLabel: '5', colorLabel: 'Red White' });
    expect((await service.detail(g.id)).variantCount).toBe(2);
    await expect(service.detach(g.id, 1)).rejects.toThrow('no longer');
    await service.detach(h.id, 1);
    expect(await service.forProduct(1)).toBeNull();
    await service.rename(h.id, { name: 'Sample Renamed' });
    expect((await service.detail(h.id)).name).toBe('Sample Renamed');
    await expect(service.setVariant(g.id, 4, { expectedGroupId: null })).rejects.toThrow('inactive');
    expect(await snapshot()).toEqual(before);
    expect((await service.candidates()).map(p => p.productId)).not.toContain(4);
    await expect(migration.down(runner)).rejects.toThrow('Product groups exist');
    await service.detach(g.id, 2);
    await service.detach(g.id, 3);
    await runner.query('DELETE FROM product_groups');
    await migration.down(runner);
    expect(await snapshot()).toEqual(before);
  });
});
