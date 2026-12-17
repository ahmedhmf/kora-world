import { Test, TestingModule } from '@nestjs/testing';
import { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { App } from 'supertest/types';
import { randomUUID } from 'node:crypto';
import { DataSource } from 'typeorm';
import { ProductsService } from '../src/products/products.service';
import { ProductCategory } from '../src/products/entities/product.entity';
import { WarehouseService } from '../src/warehouse/warehouse.service';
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

  (rehearsal ? it : it.skip)('calculates independent SKU availability using actual event peak, inactive locations and physical balances', async () => {
    const db = app.get(DataSource);
    const [target] = await db.query('SELECT current_database() AS database');
    if (target.database !== 'kora_test') throw new Error('Unsafe stock fixture database');
    const service = app.get(WarehouseService);
    const tag = randomUUID().slice(0,8);
    const [supplier] = await db.query('INSERT INTO suppliers(name) VALUES ($1) RETURNING id',['Availability '+tag]);
    const [sku] = await db.query('INSERT INTO products(supplier_id,article_number,name,unit_price) VALUES ($1,$2,$3,10) RETURNING id',[supplier.id,'STOCK-'+tag,'Test availability']);
    const [other] = await db.query('INSERT INTO products(supplier_id,article_number,name,unit_price) VALUES ($1,$2,$3,10) RETURNING id',[supplier.id,'OTHER-'+tag,'Test other variant']);
    const [empty] = await db.query('INSERT INTO products(supplier_id,article_number,name,unit_price) VALUES ($1,$2,$3,10) RETURNING id',[supplier.id,'EMPTY-'+tag,'Test no stock']);
    const [site] = await db.query('INSERT INTO warehouse_sites(code,name) VALUES ($1,$2) RETURNING id',['S-'+tag,'Active warehouse '+tag]);
    const [inactive] = await db.query('INSERT INTO warehouse_sites(code,name,is_active) VALUES ($1,$2,FALSE) RETURNING id',['I-'+tag,'Inactive warehouse '+tag]);
    const [emptySite] = await db.query('INSERT INTO warehouse_sites(code,name) VALUES ($1,$2) RETURNING id',['E-'+tag,'Empty warehouse '+tag]);
    const loc = async (warehouseId:number, code:string, active:boolean) => (await db.query('INSERT INTO warehouse_locations(warehouse_id,code,name,is_active) VALUES ($1,$2,$2,$3) RETURNING id',[warehouseId,code,active]))[0].id;
    const a=await loc(site.id,'A',true), b=await loc(site.id,'B',true), c=await loc(site.id,'C',false), d=await loc(inactive.id,'D',true);
    await db.query('INSERT INTO warehouse_stock(location_id,product_id,quantity) VALUES ($1,$5,100),($2,$5,30),($3,$5,20),($4,$5,15),($1,$6,500)',[a,b,c,d,sku.id,other.id]);
    const [event] = await db.query("INSERT INTO events(title,category,start_date,end_date) VALUES ($1,'other',NOW(),NOW()+interval '10 days') RETURNING id",['Availability '+tag]);
    const reserve = (location:number,quantity:number,start:number,end:number,status:string) => db.query(
      "INSERT INTO event_stock_reservations(event_id,warehouse_id,location_id,product_id,quantity,starts_at,ends_at,status) VALUES ($1,$2,$3,$4,$5,NOW()+$6*interval '1 day',NOW()+$7*interval '1 day',$8)",
      [event.id,site.id,location,sku.id,quantity,start,end,status]);
    await reserve(a,30,1,3,'active');
    await reserve(a,20,2,4,'active');
    await reserve(a,60,5,6,'active');
    await reserve(a,90,-3,-1,'active');
    await reserve(a,90,1,5,'cancelled');
    await reserve(a,90,1,5,'dispatched');
    // Simulate inconsistent imported commitments: clamp availability per location, never borrow from another location.
    await reserve(b,50,1,3,'active');
    const before = await db.query('SELECT * FROM warehouse_stock WHERE product_id=$1 ORDER BY location_id',[sku.id]);
    const result = await service.productAvailability(sku.id);
    expect(result.totals).toEqual({physical:165,excluded:35,eventProtected:90,available:40,eventShortfall:20});
    expect(result.warehouses).toEqual(expect.arrayContaining([
      expect.objectContaining({warehouseId:site.id,physical:150,excluded:20,eventProtected:90,available:40,eventShortfall:20}),
      expect.objectContaining({warehouseId:inactive.id,physical:15,excluded:15,eventProtected:0,available:0,eventShortfall:0}),
      expect.objectContaining({warehouseId:emptySite.id,physical:0,available:0}),
    ]));
    expect((await service.productAvailability(other.id)).totals.available).toBe(500);
    expect((await service.productAvailability(empty.id)).totals).toEqual({physical:0,excluded:0,eventProtected:0,available:0,eventShortfall:0});
    expect(await db.query('SELECT * FROM warehouse_stock WHERE product_id=$1 ORDER BY location_id',[sku.id])).toEqual(before);
    // Step 2.2: plans are SKU-specific, bounded, revisioned and never mutate stock.
    const [actor] = await db.query('INSERT INTO users(email,password,name,role) VALUES ($1,$2,$3,$4) RETURNING id',
      [tag+'@allocation.example.invalid','not-a-login-password','Allocation fixture','admin']);
    const zero={expectedRevision:0,online:0,b2b:0,retail:0,buffer:0};
    expect(result.allocation).toMatchObject({revision:0,allocated:0,unallocated:40,shortfall:0});
    await expect(service.setChannelAllocation(sku.id,{...zero,online:41},actor.id)).rejects.toThrow('exceeds');
    await expect(service.setChannelAllocation(sku.id,{...zero,b2b:-1},actor.id)).rejects.toThrow('non-negative');
    await expect(service.setChannelAllocation(sku.id,{...zero,retail:0.5},actor.id)).rejects.toThrow('non-negative');
    await expect(service.setChannelAllocation(sku.id,{...zero,buffer:'1' as unknown as number},actor.id)).rejects.toThrow('non-negative');
    const saved=await service.setChannelAllocation(sku.id,{...zero,online:20,b2b:5,retail:5,buffer:5},actor.id);
    expect(saved.allocation).toMatchObject({revision:1,online:20,b2b:5,retail:5,buffer:5,allocated:35,unallocated:5,shortfall:0,updatedById:actor.id});
    expect((await service.productAvailability(other.id)).allocation).toMatchObject({revision:0,allocated:0,unallocated:500});
    const competing=await Promise.allSettled([
      service.setChannelAllocation(sku.id,{...zero,expectedRevision:1,online:35},actor.id),
      service.setChannelAllocation(sku.id,{...zero,expectedRevision:1,b2b:35},actor.id)
    ]);
    expect(competing.filter(x=>x.status==='fulfilled')).toHaveLength(1);
    expect(competing.filter(x=>x.status==='rejected')).toHaveLength(1);
    expect((await service.productAvailability(sku.id)).allocation).toMatchObject({revision:2,allocated:35});
    expect(await db.query('SELECT * FROM warehouse_stock WHERE product_id=$1 ORDER BY location_id',[sku.id])).toEqual(before);
    await db.query('UPDATE warehouse_stock SET quantity=80 WHERE location_id=$1 AND product_id=$2',[a,sku.id]);
    expect((await service.productAvailability(sku.id)).allocation).toMatchObject({revision:2,allocated:35,unallocated:0,shortfall:15});
    const reduced=await service.setChannelAllocation(sku.id,{...zero,expectedRevision:2,online:10,buffer:5},actor.id);
    expect(reduced.allocation).toMatchObject({revision:3,allocated:15,unallocated:5,shortfall:0});
    expect(await db.query('SELECT revision FROM commerce_channel_allocation_revisions WHERE product_id=$1 ORDER BY revision',[sku.id])).toEqual([{revision:1},{revision:2},{revision:3}]);
    // Restore stock for the pre-existing inactive SKU assertions.
    await db.query('UPDATE warehouse_stock SET quantity=100 WHERE location_id=$1 AND product_id=$2',[a,sku.id]);
    await db.query('UPDATE products SET is_active=FALSE WHERE id=$1',[sku.id]);
    expect((await service.productAvailability(sku.id)).allocation).toMatchObject({allocated:15,shortfall:15});
    await expect(service.setChannelAllocation(sku.id,{...zero,expectedRevision:3,online:1},actor.id)).rejects.toThrow('exceeds');
    expect((await service.setChannelAllocation(sku.id,{...zero,expectedRevision:3},actor.id)).allocation).toMatchObject({revision:4,allocated:0,shortfall:0});
    expect((await service.productAvailability(sku.id)).totals).toEqual({physical:165,excluded:165,eventProtected:0,available:0,eventShortfall:0});
    await expect(service.productAvailability(0)).rejects.toThrow('Invalid product');
    await expect(service.productAvailability(2147483647)).rejects.toThrow('Product not found');
  },30000);

  afterEach(async () => {
    await app.close();
  });
});
