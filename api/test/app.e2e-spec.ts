import { Test, TestingModule } from '@nestjs/testing';
import { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { App } from 'supertest/types';
import { randomUUID } from 'node:crypto';
import { DataSource } from 'typeorm';
import { ProductsService } from '../src/products/products.service';
import { ProductCategory } from '../src/products/entities/product.entity';
import { AppModule } from './../src/app.module';

describe('AppController (e2e)', () => {
  let app: INestApplication<App>;

  beforeEach(async () => {
    const moduleFixture: TestingModule = await Test.createTestingModule({
      imports: [AppModule],
    }).compile();

    app = moduleFixture.createNestApplication();
    await app.init();
  });

  it('/ (GET)', () => {
    return request(app.getHttpServer())
      .get('/')
      .expect(200)
      .expect('Hello World!');
  });

  const rehearsal = process.env.COMMERCE_PRICING_INTEGRATION_TEST === '1' &&
    process.env.DATABASE_NAME === 'kora_test' && ['localhost','127.0.0.1','::1'].includes(process.env.DATABASE_HOST ?? '');

  (rehearsal ? it : it.skip)('creates complete ERP variants atomically and preserves independent prices', async () => {
    const db = app.get(DataSource);
    const [target] = await db.query('SELECT current_database() AS database');
    if (target.database !== 'kora_test') throw new Error('Unsafe variant fixture database');
    const service = app.get(ProductsService);
    const tag = randomUUID().slice(0, 8);
    const [supplier] = await db.query('INSERT INTO suppliers(name) VALUES ($1) RETURNING id', ['Variant test ' + tag]);
    const base = { supplierId: supplier.id, name: 'Test ' + tag, category: ProductCategory.FOOTBALL,
      collection: 'V' + tag, year: 2026, unitPrice: 10, currency: 'USD', size: '5' };
    const source = await service.create({...base, onePcPrice: 3199});
    const groupName = 'Variant family ' + tag;
    const duplicate = {...base, name: 'Duplicate ' + tag};
    // Duplicate combination during initial family creation rolls back the new SKU and group.
    await expect(service.createVariant(source.id, {expectedGroupId:null,groupName,sourceColorLabel:'White',colorLabel:' white ',sizeLabel:'5',product:duplicate})).rejects.toThrow('size and color');
    expect(await db.query('SELECT id FROM product_groups WHERE name=$1',[groupName])).toEqual([]);
    expect(await db.query('SELECT id FROM products WHERE name=$1',[duplicate.name])).toEqual([]);
    const variant = await service.createVariant(source.id,{expectedGroupId:null,groupName,sourceColorLabel:'White',colorLabel:'Blue',sizeLabel:'4',
      product:{...base,name:'Blue '+tag,size:'4',unitPrice:12,onePcPrice:123,bulkPrice:100}});
    const [member] = await db.query('SELECT group_id FROM product_group_variants WHERE product_id=$1',[source.id]);
    const third = await service.createVariant(source.id,{expectedGroupId:member.group_id,colorLabel:'Red',sizeLabel:'5',
      product:{...base,name:'Red '+tag}});
    const variants = await db.query('SELECT product_id,size_label,color_label FROM product_group_variants WHERE group_id=$1 ORDER BY product_id',[member.group_id]);
    expect(variants).toEqual([
      {product_id:source.id,size_label:'5',color_label:'White'},
      {product_id:variant.id,size_label:'4',color_label:'Blue'},
      {product_id:third.id,size_label:'5',color_label:'Red'},
    ]);
    expect(new Set([source.articleNumber,variant.articleNumber,third.articleNumber]).size).toBe(3);
    await expect(service.createVariant(source.id,{expectedGroupId:null,groupName,colorLabel:'Green',product:base})).rejects.toThrow('family changed');
    await expect(service.createVariant(source.id,{expectedGroupId:member.group_id,colorLabel:'Blue',sizeLabel:'4',
      product:{...base,name:duplicate.name,size:'4'}})).rejects.toThrow('size and color');
    expect(await db.query('SELECT id FROM products WHERE name=$1',[duplicate.name])).toEqual([]);
    const [unchanged] = await db.query('SELECT one_pc_price FROM products WHERE id=$1',[source.id]);
    expect(Number(unchanged.one_pc_price)).toBe(3199);
    const [newSku] = await db.query('SELECT one_pc_price,bulk_price FROM products WHERE id=$1',[variant.id]);
    expect(newSku.one_pc_price).toBeNull();
    expect(newSku.bulk_price).toBeNull();
    expect(await db.query('SELECT product_id FROM product_prices WHERE product_id=$1',[variant.id])).toEqual([]);
    expect(await db.query('SELECT product_id FROM product_b2b_prices WHERE product_id=$1',[variant.id])).toEqual([]);
  },30000);

  afterEach(async () => {
    await app.close();
  });
});
