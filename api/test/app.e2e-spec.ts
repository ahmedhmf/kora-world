import * as supportMailer from '../src/storefront/order-confirmation-email';
import {SupportNotification} from '../src/commerce-support/support-notification';
import {CommerceAnalyticsService} from '../src/commerce-analytics/analytics.service';
import {parseAnalyticsFilters} from '../src/commerce-analytics/analytics-policy';
import {signJwt, hashPassword} from '../src/auth/crypto-auth.helper';
import { User } from '../src/users/entities/user.entity';
import { Account } from '../src/accounts/entities/account.entity';
import {ReturnsService} from '../src/commerce-returns/returns.service';
import {ShippingOperationsService} from '../src/commerce-shipping/shipping-operations.service';
import { Test, TestingModule } from '@nestjs/testing';
import { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { App } from 'supertest/types';
import { randomUUID, createHmac, createHash } from 'node:crypto';
import { DataSource } from 'typeorm';
import { ProductsService } from '../src/products/products.service';
import { ProductCategory } from '../src/products/entities/product.entity';
import { CommerceOrdersService } from '../src/commerce-orders/commerce-orders.service';
import { CommerceReservationsService } from '../src/warehouse/commerce-reservations.service';
import { WarehouseService } from '../src/warehouse/warehouse.service';
import { AppModule } from './../src/app.module';
import { CommerceListingsService } from '../src/commerce-listings/commerce-listings.service';
import { CommerceMediaService } from '../src/commerce-media/commerce-media.service';
import { CommerceGroupsService } from '../src/commerce-groups/commerce-groups.service';
import sharp from 'sharp';
import { CommerceWorkspaceService } from '../src/commerce-workspace/commerce-workspace.service';
import { GuestCheckoutService } from '../src/storefront/guest-checkout.service';
import { TurnstileVerifier } from '../src/storefront/turnstile-verifier';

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

  it('enforces supplier access and excludes password hashes from loaded user relations', async () => {
    const db = app.get(DataSource);
    const tag = randomUUID();
    const [supplier] = await db.query('INSERT INTO suppliers(name) VALUES ($1) RETURNING id', ['Audit fixture ' + tag]);
    const password = 'Fixture-password-123!';
    const [actor] = await db.query(
      'INSERT INTO users(email,name,password,role,supplier_id) VALUES ($1,$2,$3,$4,$5) RETURNING id',
      [tag + '@audit.example.invalid', 'Audit supplier', hashPassword(password), 'supplier', supplier.id],
    );
    const [account] = await db.query(
      'INSERT INTO accounts(company_name,account_number,customer_type,primary_contact_name,assigned_sales_rep_id) VALUES ($1,$2,$3,$4,$5) RETURNING id',
      ['Audit fixture', 'AUD-' + tag, 'Distributor', 'Private contact', actor.id],
    );
    try {
      const loaded = await db.getRepository(Account).findOne({ where: { id: account.id }, relations: { assignedSalesRep: true } });
      expect(loaded?.assignedSalesRep?.id).toBe(actor.id);
      expect(loaded?.assignedSalesRep?.password).toBeUndefined();
      expect((await db.getRepository(User).findOneBy({ id: actor.id }))?.password).toBeUndefined();
      const login = await request(app.getHttpServer()).post('/auth/login').send({ email: tag + '@audit.example.invalid', password }).expect(200);
      expect(login.body.user).not.toHaveProperty('password');
      const cookie = (login.headers['set-cookie'] as unknown as string[])[0].split(';')[0];
      // The application fixture omits main.ts cookie parser middleware; exercise bearer fallback instead.
      const bearer = 'Bearer ' + cookie.slice(cookie.indexOf('=') + 1);
      await request(app.getHttpServer()).get('/payments').set('Authorization', bearer).expect(403);
      await request(app.getHttpServer()).get('/accounts/' + account.id).set('Authorization', bearer).expect(403);
      await request(app.getHttpServer()).get('/suppliers').set('Authorization', bearer).expect(403);
      await request(app.getHttpServer()).get('/attachments/public/missing.pdf').expect(401);
      await request(app.getHttpServer()).get('/attachments/download/missing.pdf').set('Authorization', bearer).expect(403);
      await request(app.getHttpServer()).get('/accounts').set('Authorization', bearer).expect(200);
      await db.query('UPDATE users SET supplier_id=NULL WHERE id=$1', [actor.id]);
      await request(app.getHttpServer()).get('/samples').set('Authorization', bearer).expect(403);
    } finally {
      await db.query('DELETE FROM accounts WHERE id=$1', [account.id]);
      await db.query('DELETE FROM users WHERE id=$1', [actor.id]);
      await db.query('DELETE FROM suppliers WHERE id=$1', [supplier.id]);
    }
  });

  it('exposes minimal liveness and readiness without private details',async()=>{
    await request(app.getHttpServer()).get('/health/live').expect(200).expect('Cache-Control','no-store').expect({status:'ok'});
    await request(app.getHttpServer()).get('/health/ready').expect(200).expect({status:'ok'});
  });

  const rehearsal = process.env.COMMERCE_PRICING_INTEGRATION_TEST === '1' &&
    process.env.DATABASE_NAME === 'kora_test' && ['localhost','127.0.0.1','::1'].includes(process.env.DATABASE_HOST ?? '');

  (rehearsal ? it : it.skip)('provides read-only commerce workspace data with actual PostgreSQL and denies anonymous access', async () => {
    const db=app.get(DataSource);
    const [target]=await db.query('SELECT current_database() AS database');
    if(target.database!=='kora_test')throw new Error('Unsafe workspace fixture database');
    const workspace=app.get(CommerceWorkspaceService);
    const tag='Workspace '+randomUUID().slice(0,8);
    const [supplier]=await db.query('INSERT INTO suppliers(name) VALUES ($1) RETURNING id',[tag]);
    const product=await app.get(ProductsService).create({supplierId:supplier.id,name:tag,category:ProductCategory.FOOTBALL,
      collection:'WS',year:2026,unitPrice:10,currency:'USD',size:'5'});
    const overview=await workspace.overview();
    expect(overview.orders.recentOrders).toBeGreaterThanOrEqual(0);
    expect(overview.inventory.available).toBeGreaterThanOrEqual(0);
    expect(overview.money.capturedMinor).toBeGreaterThanOrEqual(0);
    const listing=await workspace.listings({search:tag,filter:'missing',offset:0});
    expect(listing.items).toEqual([expect.objectContaining({kind:'sku',id:product.id,state:'missing',ready:false})]);
    const stock=await workspace.inventory({search:tag,filter:'all',offset:0});
    expect(stock.items).toEqual([expect.objectContaining({id:product.id,available:0,held:0,allocated:0})]);
    expect((await workspace.inventory({search:tag,filter:'',offset:0})).items).toEqual([]);
    const orders=app.get(CommerceOrdersService);
    expect(await orders.list(undefined,undefined,'shipping')).toHaveProperty('orders');
    expect(await orders.list(undefined,undefined,'payments')).toHaveProperty('orders');
    for(const path of ['overview','listings','inventory'])await request(app.getHttpServer()).get('/commerce-workspace/'+path).expect(401);
  });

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

  (rehearsal ? it : it.skip)('protects location-backed online holds, expires, confirms and fulfills exactly once', async ()=>{
    const db=app.get(DataSource), warehouse=app.get(WarehouseService), commerce=app.get(CommerceReservationsService);
    const [target]=await db.query('SELECT current_database() AS database');
    if(target.database!=='kora_test')throw new Error('Unsafe reservation fixture database');
    const tag=randomUUID().slice(0,8);
    const [actor]=await db.query('INSERT INTO users(email,password,name,role) VALUES($1,$2,$3,$4) RETURNING id',[tag+'@reservation.example.invalid','fixture','Reservation fixture','admin']);
    const [supplier]=await db.query('INSERT INTO suppliers(name) VALUES($1) RETURNING id',['Reservation '+tag]);
    const product=async(code:string)=>(await db.query('INSERT INTO products(supplier_id,article_number,name,unit_price) VALUES($1,$2,$2,10) RETURNING id',[supplier.id,code+'-'+tag]))[0].id;
    const sku=await product('HOLD'),other=await product('OTHER');
    const [site]=await db.query('INSERT INTO warehouse_sites(code,name) VALUES($1,$1) RETURNING id',['H-'+tag]);
    const [loc]=await db.query("INSERT INTO warehouse_locations(warehouse_id,code,name) VALUES($1,'A','A') RETURNING id",[site.id]);
    await db.query('INSERT INTO warehouse_stock(location_id,product_id,quantity) VALUES($1,$2,100),($1,$3,20)',[loc.id,sku,other]);
    const [event]=await db.query("INSERT INTO events(title,category,start_date,end_date) VALUES($1,'other',NOW(),NOW()+interval '10 days') RETURNING id",['Reservation '+tag]);
    const eventHold=(qty:number)=>db.query("INSERT INTO event_stock_reservations(event_id,warehouse_id,location_id,product_id,quantity,starts_at,ends_at,status) VALUES($1,$2,$3,$4,$5,NOW()+interval '1 day',NOW()+interval '3 days','active')",[event.id,site.id,loc.id,sku,qty]);
    await eventHold(20);
    const plan={expectedRevision:0,online:60,b2b:10,retail:5,buffer:5};
    await warehouse.setChannelAllocation(sku,plan,actor.id);
    await warehouse.setChannelAllocation(other,{...plan,online:10,b2b:0,retail:0,buffer:0},actor.id);
    const input=(key:string,quantity:number)=>({reference:tag+'-'+key,items:[{productId:sku,quantity}]});
    const reserve=(key:string,quantity:number)=>commerce.reserve(input(key,quantity),actor.id);
    await expect(commerce.reserve({reference:tag+'-atomic',items:[{productId:sku,quantity:10},{productId:other,quantity:11}]},actor.id)).rejects.toThrow('Insufficient');
    await expect(commerce.get(tag+'-atomic')).rejects.toThrow('not found');
    const results=await Promise.allSettled([reserve('one',40),reserve('two',40)]);
    expect(results.filter(x=>x.status==='fulfilled')).toHaveLength(1);
    const winner=results[0].status==='fulfilled'?'one':'two';
    const reference=tag+'-'+winner;
    expect((await reserve(winner,40)).status).toBe('held');
    await expect(reserve(winner,39)).rejects.toThrow('different items');
    expect((await warehouse.productAvailability(sku)).reservation).toEqual({temporary:40,confirmed:0,held:40,onlineAvailable:20});
    expect((await warehouse.productAvailability(other)).reservation.onlineAvailable).toBe(10);
    await expect(warehouse.setChannelAllocation(sku,{...plan,expectedRevision:1,online:39},actor.id)).rejects.toThrow('active stock reservations');
    await expect(db.query('UPDATE warehouse_stock SET quantity=50 WHERE product_id=$1 AND location_id=$2',[sku,loc.id])).rejects.toThrow('reserved for online orders');
    await expect(eventHold(50)).rejects.toThrow('conflicts with online stock holds');
    expect((await commerce.transition(reference,'cancel',actor.id)).status).toBe('cancelled');
    expect((await warehouse.productAvailability(sku)).reservation.onlineAvailable).toBe(60);
    const exp=await reserve('expired',60);
    await db.query("UPDATE commerce_stock_reservations SET expires_at=clock_timestamp()-interval '1 second' WHERE reference=$1",[exp.reference]);
    expect((await commerce.get(exp.reference)).status).toBe('expired');
    expect((await warehouse.productAvailability(sku)).reservation.onlineAvailable).toBe(60);
    await expect(commerce.transition(exp.reference,'confirm',actor.id)).rejects.toThrow('expired');
    const paid=await reserve('paid',20);
    expect((await commerce.transition(paid.reference,'confirm',actor.id)).status).toBe('confirmed');
    await db.query("UPDATE commerce_stock_reservations SET expires_at=clock_timestamp()-interval '1 second' WHERE reference=$1",[paid.reference]);
    expect((await warehouse.productAvailability(sku)).reservation.confirmed).toBe(20);
    expect((await commerce.transition(paid.reference,'fulfill',actor.id)).status).toBe('fulfilled');
    expect((await commerce.transition(paid.reference,'fulfill',actor.id)).status).toBe('fulfilled');
    expect((await warehouse.productAvailability(sku))).toMatchObject({totals:{physical:80,available:60},allocation:{revision:2,online:40},reservation:{held:0,onlineAvailable:40}});
    expect(await db.query('SELECT quantity_change FROM warehouse_movements WHERE reference=$1',['WEB-'+paid.reference])).toEqual([{quantity_change:-20}]);

    // Step 2.4: order and reservation share a transaction; prices are immutable snapshots.
    const orders=app.get(CommerceOrdersService);
    const [list]=await db.query("SELECT id FROM price_lists WHERE code='EG-RETAIL-EGP'");
    await db.query('INSERT INTO product_prices(product_id,price_list_id,amount_minor,created_by_id,updated_by_id) VALUES($1,$3,319900,$4,$4),($2,$3,149900,$4,$4)',[sku,other,list.id,actor.id]);
    const orderInput={requestKey:randomUUID(),customerName:'Fixture customer',customerPhone:'+201000000000',customerEmail:'fixture@example.invalid',
      shippingAddress:'Test address',shippingCity:'Cairo',shippingGovernorate:'Cairo',shippingMinor:5000,
      items:[{productId:sku,quantity:2,expectedUnitPriceMinor:319900},{productId:other,quantity:1,expectedUnitPriceMinor:149900}]};
    const stale={...orderInput,requestKey:randomUUID(),items:[{...orderInput.items[0],expectedUnitPriceMinor:1}]};
    await expect(orders.create(stale,actor.id)).rejects.toThrow('Retail price changed');
    expect(await db.query('SELECT reference FROM commerce_stock_reservations WHERE reference=$1',['order:'+stale.requestKey])).toEqual([]);
    const [order,retry]=await Promise.all([orders.create(orderInput,actor.id),orders.create(orderInput,actor.id)]);
    expect(order.id).toBe(retry.id);
    expect(order).toMatchObject({status:'awaiting_payment',paymentStatus:'pending',subtotalMinor:789700,shippingMinor:5000,totalMinor:794700});
    expect(order.lines).toEqual(expect.arrayContaining([expect.objectContaining({productId:sku,unitPriceMinor:319900,quantity:2})]));
    await expect(orders.create({...orderInput,shippingMinor:0},actor.id)).rejects.toThrow('different details');
    await expect(commerce.transition(order.reservationReference,'confirm',actor.id)).rejects.toThrow('owning order');
    await expect(orders.transition(order.id,'fulfill',{},actor.id)).rejects.toThrow('confirmed paid');
    await expect(orders.transition(order.id,'confirm',{reference:tag+'-PAY',amountMinor:1},actor.id)).rejects.toThrow('equal the order total');
    await db.query('UPDATE product_prices SET amount_minor=350000 WHERE product_id=$1 AND price_list_id=$2',[sku,list.id]);
    expect((await orders.get(order.id)).lines.find((l:{productId:number})=>l.productId===sku).unitPriceMinor).toBe(319900);
    const payment={reference:tag+'-PAY',amountMinor:order.totalMinor};
    expect((await orders.transition(order.id,'confirm',payment,actor.id)).status).toBe('confirmed');
    expect((await orders.transition(order.id,'confirm',payment,actor.id)).status).toBe('confirmed');
    await expect(orders.transition(order.id,'cancel',{reason:'test'},actor.id)).rejects.toThrow('refund');
    await expect(orders.transition(order.id,'fulfill',{},actor.id)).rejects.toThrow('packing and dispatch');
    await expect(orders.transition(order.id,'dispatch',{courier:'Fixture',trackingNumber:tag+'-1'},actor.id)).rejects.toThrow('Pack');
    expect((await orders.transition(order.id,'pack',{},actor.id)).shipmentStatus).toBe('packed');
    const tracking={courier:'Fixture',trackingNumber:tag+'-1'};
    expect((await orders.transition(order.id,'dispatch',tracking,actor.id)).status).toBe('fulfilled');
    expect((await orders.transition(order.id,'dispatch',tracking,actor.id)).history.map((h:{action:string})=>h.action)).toEqual(['created','payment_recorded','packed','dispatched']);
    expect(await db.query('SELECT quantity_change FROM warehouse_movements WHERE reference=$1 ORDER BY product_id',['WEB-'+order.reservationReference])).toEqual([{quantity_change:-2},{quantity_change:-1}]);
    // S11: partial stock return and separate verified refunds (test DB only).
    await orders.transition(order.id,'deliver',{},actor.id);
    const returns=app.get(ReturnsService);
    await request(app.getHttpServer()).get('/commerce-returns').expect(401);
    const partial={requestKey:randomUUID(),kind:'return',reason:'damaged',locale:'en',items:[{productId:sku,quantity:1}]};
    const start=await returns.create(order.id,partial,actor.id);
    expect((await returns.create(order.id,partial,actor.id)).id).toBe(start.id);
    await expect(returns.create(order.id,{...partial,requestKey:randomUUID(),items:[{productId:sku,quantity:2}]},actor.id)).rejects.toThrow('exceed');
    await expect(orders.transition(order.id,'return',{reason:'double return',restock:true},actor.id)).rejects.toThrow('duplicate');
    const beforeReturn=(await warehouse.productAvailability(sku)).totals.physical;
    let caseDetail=await returns.detail(start.id);
    caseDetail=await returns.update(start.id,{action:'approve',revision:caseDetail.revision,verified:true,staffNote:'Reviewed'},actor.id,true);
    caseDetail=await returns.update(start.id,{action:'inspect',revision:caseDetail.revision,verified:true,staffNote:'Physically inspected',items:[{productId:sku,saleable:1,damaged:0,discarded:0}]},actor.id,true);
    expect(caseDetail.merchandiseMinor).toBe(319900);
    expect((await warehouse.productAvailability(sku)).totals.physical).toBe(beforeReturn+1);
    const refund={action:'complete',revision:caseDetail.revision,verified:true,staffNote:'Externally verified',amountMinor:319900,shippingRefundMinor:0,reference:tag+'-PARTIAL'};
    await expect(returns.update(start.id,refund,actor.id,false)).rejects.toThrow('administrators');
    expect((await returns.update(start.id,refund,actor.id,true)).refundedMinor).toBe(319900);
    await expect(returns.update(start.id,refund,actor.id,true)).rejects.toThrow('refresh');
    expect((await orders.get(order.id)).paymentStatus).toBe('paid');
    expect((await orders.get(order.id)).shipmentStatus).toBe('delivered');
    const remaining=await returns.create(order.id,{...partial,requestKey:randomUUID(),items:[{productId:sku,quantity:1},{productId:other,quantity:1}]},actor.id);
    let remainingDetail=await returns.detail(remaining.id);
    remainingDetail=await returns.update(remaining.id,{action:'approve',revision:remainingDetail.revision,verified:true,staffNote:'Reviewed remaining items'},actor.id,true);
    const physicalOther=(await warehouse.productAvailability(other)).totals.physical;
    remainingDetail=await returns.update(remaining.id,{action:'inspect',revision:remainingDetail.revision,verified:true,staffNote:'Not saleable',items:[{productId:sku,saleable:0,damaged:1,discarded:0},{productId:other,saleable:0,damaged:0,discarded:1}]},actor.id,true);
    expect(remainingDetail.merchandiseMinor).toBe(469800);
    expect((await warehouse.productAvailability(sku)).totals.physical).toBe(beforeReturn+1);
    expect((await warehouse.productAvailability(other)).totals.physical).toBe(physicalOther);
    expect((await orders.get(order.id)).shipmentStatus).toBe('returned');
    expect((await returns.update(remaining.id,{...refund,revision:remainingDetail.revision,amountMinor:474800,shippingRefundMinor:5000,reference:tag+'-REMAINING'},actor.id,true)).refundedMinor).toBe(474800);
    expect((await orders.get(order.id)).paymentStatus).toBe('refunded');
    // S12: the same real ledger must yield zero net collections after two refunds.
    const analytics=app.get(CommerceAnalyticsService);
    const filters=parseAnalyticsFilters({governorate:'Cairo'});
    const adminToken='Bearer '+signJwt({sub:actor.id,email:tag+'@reservation.example.invalid',name:'Fixture',role:'admin',supplierId:null},process.env.JWT_SECRET||'kora_super_secret_jwt_key_2026',120);
    const [employee]=await db.query('INSERT INTO users(email,password,name,role) VALUES($1,$2,$3,$4) RETURNING id',[tag+'@analytics.example.invalid','fixture','Analytics fixture','employee']);
    const staffToken='Bearer '+signJwt({sub:employee.id,email:tag+'@analytics.example.invalid',name:'Fixture employee',role:'employee',supplierId:null},process.env.JWT_SECRET||'kora_super_secret_jwt_key_2026',120);
    await request(app.getHttpServer()).get('/commerce-analytics').expect(401);
    await request(app.getHttpServer()).get('/commerce-analytics/export').expect(401);
    await request(app.getHttpServer()).get('/commerce-analytics/costs').set('Authorization',staffToken).expect(403);
    const staffView=await request(app.getHttpServer()).get('/commerce-analytics?governorate=Cairo').set('Authorization',staffToken).expect(200);
    expect(staffView.body.profitability).toBeNull();
    expect(staffView.body.products.find((p:{productId:number})=>p.productId===sku)).toMatchObject({orderedUnits:2,shippedUnits:2,inspectedUnits:2,saleableUnits:1,damagedUnits:1,netMerchandiseMinor:0});
    expect(staffView.body.products.find((p:{productId:number})=>p.productId===other)).toMatchObject({discardedUnits:1,netMerchandiseMinor:0});
    expect(staffView.body.returns).toMatchObject({cases:2,refundMinor:794700,shippingRefundMinor:5000});
    expect(staffView.body.summary).toMatchObject({capturedMinor:794700,refundedMinor:794700,netMinor:0});
    expect(staffView.body.cash).toMatchObject({capturedMinor:794700,refundedMinor:794700,netMinor:0});
    expect(JSON.stringify(staffView.body)).not.toContain('fixture@example.invalid');
    const config=(await request(app.getHttpServer()).get('/commerce-analytics/costs').set('Authorization',adminToken).expect(200)).body;
    const setDefaults={kind:'defaults',revision:config.revision,packagingMinor:500,shippingMinor:15000};
    await request(app.getHttpServer()).post('/commerce-analytics/costs').set('Authorization',staffToken).send(setDefaults).expect(403);
    let next=await analytics.configure(setDefaults,actor.id);
    await expect(analytics.configure(setDefaults,actor.id)).rejects.toThrow('changed');
    next=await analytics.configure({kind:'sku',revision:next.revision,productId:sku,amountMinor:140000,sourceNote:'Fixture EGP'},actor.id);
    await analytics.configure({kind:'sku',revision:next.revision,productId:other,amountMinor:48000,sourceNote:'Fixture EGP'},actor.id);
    const metrics=await analytics.report(filters,true);
    expect(metrics.profitability).toMatchObject({eligibleOrders:1,coveredOrders:1,landedCostMinor:188000,packagingCostMinor:500,shippingCostMinor:15000,estimatedContributionMinor:-203500});
    const excel=await request(app.getHttpServer()).get('/commerce-analytics/export?governorate=Cairo').set('Authorization',adminToken).expect(200);
    expect(excel.headers['content-type']).toContain('spreadsheetml.sheet');
    expect(excel.headers['content-disposition']).toContain('.xlsx');
    // Event timing is independent of order cohort timing (a refund may occur months later).
    const [originalDate]=await db.query('SELECT created_at FROM commerce_orders WHERE id=$1',[order.id]);
    await db.query("UPDATE commerce_orders SET created_at=clock_timestamp()-interval '60 days' WHERE id=$1",[order.id]);
    try {
      const delayed=await analytics.report(filters,false);
      expect(delayed.summary.orders).toBe(0);
      expect(delayed.cash).toMatchObject({capturedMinor:794700,refundedMinor:794700,netMinor:0});
      const codOnly=await analytics.report({...filters,payment:'cod'},false);
      expect(codOnly.cash).toMatchObject({capturedMinor:0,refundedMinor:0});
    } finally { await db.query('UPDATE commerce_orders SET created_at=$2 WHERE id=$1',[order.id,originalDate.created_at]); }
    const second=await orders.create({...orderInput,requestKey:randomUUID(),items:[{productId:sku,quantity:1,expectedUnitPriceMinor:350000}]},actor.id);
    await expect(orders.transition(second.id,'confirm',{reference:payment.reference,amountMinor:second.totalMinor},actor.id)).rejects.toThrow('already recorded');
    expect((await commerce.get(second.reservationReference)).status).toBe('held');
    await orders.transition(second.id,'confirm',{reference:tag+'-PAY2',amountMinor:second.totalMinor},actor.id);
    expect((await orders.transition(second.id,'refund-cancel',{reference:tag+'-REFUND',amountMinor:second.totalMinor,reason:'Refund verified'},actor.id))).toMatchObject({status:'cancelled',paymentStatus:'refunded'});
    const third=await orders.create({...orderInput,requestKey:randomUUID(),items:[{productId:sku,quantity:1,expectedUnitPriceMinor:350000}]},actor.id);
    await db.query("UPDATE commerce_stock_reservations SET expires_at=clock_timestamp()-interval '1 second' WHERE reference=$1",[third.reservationReference]);
    expect((await orders.get(third.id)).status).toBe('expired');
    expect((await orders.list('expired')).orders).toEqual(expect.arrayContaining([expect.objectContaining({id:third.id})]));
    await expect(orders.transition(third.id,'confirm',{reference:tag+'-LATE',amountMinor:third.totalMinor},actor.id)).rejects.toThrow('expired');
    expect((await orders.transition(third.id,'cancel',{reason:'Expired'},actor.id)).status).toBe('cancelled');
    // Step 2.5: no invented rates, free threshold, COD and inspected returns.
    const region='Test '+tag;
    await expect(orders.shippingQuote(region,'350000')).rejects.toThrow('No active shipping rate');
    await orders.saveShippingRate({governorate:region,rateMinor:7000,freeFromMinor:300000,active:true,revision:0},actor.id);
    expect(await orders.shippingQuote(region,'299999')).toMatchObject({shippingMinor:7000,revision:1});
    expect(await orders.shippingQuote(region,'300000')).toMatchObject({shippingMinor:0});
    await expect(orders.saveShippingRate({governorate:region,rateMinor:8000,freeFromMinor:null,active:true,revision:0},actor.id)).rejects.toThrow('changed');
    const codInput={...orderInput,requestKey:randomUUID(),shippingGovernorate:region,shippingMode:'zone' as const,paymentMethod:'cod' as const,shippingMinor:0,items:[{productId:sku,quantity:1,expectedUnitPriceMinor:350000}]};
    await expect(orders.create({...codInput,shippingMinor:1},actor.id)).rejects.toThrow('Shipping quote changed');
    expect(await db.query('SELECT reference FROM commerce_stock_reservations WHERE reference=$1',['order:'+codInput.requestKey])).toEqual([]);
    const cod=await orders.create(codInput,actor.id);
    expect(cod).toMatchObject({status:'confirmed',paymentMethod:'cod',paymentStatus:'pending',shippingMinor:0});
    expect((await commerce.get(cod.reservationReference)).status).toBe('confirmed');
    await expect(orders.transition(cod.id,'confirm',{reference:tag+'-COD',amountMinor:cod.totalMinor},actor.id)).rejects.toThrow('after delivery');
    await orders.transition(cod.id,'pack',{},actor.id);
    // S10: operate on packed orders without issuing stock until verified handoff.
    const shippingOps=app.get(ShippingOperationsService),providerCode='fixture-'+randomUUID().slice(0,8);
    await request(app.getHttpServer()).get('/commerce-shipping/providers').expect(401);
    await shippingOps.saveProvider({code:providerCode,name:'Fixture '+tag,mode:'external_manual',active:true,revision:0},actor.id);
    const external={providerCode,verified:true,trackingNumber:tag+'-external',bookingReference:tag+'-book'};
    await expect(shippingOps.book(cod.id,{...external,verified:false},actor.id)).rejects.toThrow('Confirm');
    const beforeBooking=(await warehouse.productAvailability(sku)).totals.physical;
    const [externalBooking]=await shippingOps.book(cod.id,external,actor.id);
    expect((await shippingOps.book(cod.id,external,actor.id))[0].id).toBe(externalBooking.id);
    await expect(orders.transition(cod.id,'cancel',{reason:'cancel'},actor.id)).rejects.toThrow('Cancel the active shipping booking');
    await shippingOps.update(cod.id,externalBooking.id,{action:'cancel',revision:externalBooking.revision,reference:'Portal cancelled',verified:true},actor.id,true);
    const [internal]=await shippingOps.book(cod.id,{providerCode:'kora-direct'},actor.id);
    expect(internal.trackingNumber).toMatch(/^KORA-D-/);
    expect((await warehouse.productAvailability(sku)).totals.physical).toBe(beforeBooking);
    await expect(orders.transition(cod.id,'dispatch',{courier:'Wrong',trackingNumber:tag+'-wrong'},actor.id)).rejects.toThrow('match the active');
    await orders.transition(cod.id,'dispatch',{courier:internal.providerName,trackingNumber:internal.trackingNumber},actor.id);
    const [handedOff]=await shippingOps.bookings(cod.id);
    expect(handedOff.status).toBe('handed_off');
    await expect(shippingOps.update(cod.id,handedOff.id,{action:'cost',revision:handedOff.revision,amountMinor:1000,reference:tag+'-cost',verified:true},actor.id,false)).rejects.toThrow('administrators');
    const [costed]=await shippingOps.update(cod.id,handedOff.id,{action:'cost',revision:handedOff.revision,amountMinor:1000,reference:tag+'-cost',verified:true},actor.id,true);
    expect(costed.actualCostMinor).toBe(1000);
    expect((await orders.transition(cod.id,'out-for-delivery',{},actor.id)).shipmentStatus).toBe('out_for_delivery');
    const inTransit=await orders.transition(cod.id,'out-for-delivery',{},actor.id);
    expect(inTransit.history.filter((h:{action:string})=>h.action==='out_for_delivery')).toHaveLength(1);
    expect(inTransit.shipment.outForDeliveryAt).toBeTruthy();
    expect((await orders.transition(cod.id,'deliver',{},actor.id)).shipmentStatus).toBe('delivered');
    expect((await orders.transition(cod.id,'confirm',{reference:tag+'-COD',amountMinor:cod.totalMinor},actor.id)).paymentStatus).toBe('paid');
    const settled={reference:tag+'-statement',grossMinor:cod.totalMinor,feeMinor:1200,netMinor:cod.totalMinor-1200};
    await expect(orders.settleCod(cod.id,{...settled,netMinor:1},actor.id)).rejects.toThrow('Gross less fee');
    expect((await orders.settleCod(cod.id,settled,actor.id)).codSettlement).toMatchObject({reference:settled.reference,feeMinor:1200,netMinor:settled.netMinor});
    await orders.settleCod(cod.id,settled,actor.id);
    await expect(orders.settleCod(cod.id,{...settled,reference:'other'},actor.id)).rejects.toThrow('different details');
    const failed=await orders.create({...codInput,requestKey:randomUUID()},actor.id);
    await orders.transition(failed.id,'pack',{},actor.id);
    await orders.transition(failed.id,'dispatch',{courier:'Fixture',trackingNumber:tag+'-3'},actor.id);
    const stockBefore=(await warehouse.productAvailability(sku)).totals.physical;
    await orders.transition(failed.id,'fail',{reason:'Recipient unavailable'},actor.id);
    expect((await warehouse.productAvailability(sku)).totals.physical).toBe(stockBefore);
    const ret={reason:'All units physically received, inspected',restock:true};
    expect((await orders.transition(failed.id,'return',ret,actor.id)).shipmentStatus).toBe('returned');
    await orders.transition(failed.id,'return',ret,actor.id);
    expect((await warehouse.productAvailability(sku)).totals.physical).toBe(stockBefore+1);
    expect(await db.query('SELECT quantity_change FROM warehouse_movements WHERE reference=$1',['WEB-RETURN-'+failed.id])).toEqual([{quantity_change:1}]);
    await orders.transition(cod.id,'return',{reason:'Received damaged',restock:false},actor.id);
    expect((await orders.transition(cod.id,'refund-return',{reference:tag+'-COD-REFUND',amountMinor:cod.totalMinor},actor.id)).paymentStatus).toBe('refunded');
    expect((await warehouse.productAvailability(sku)).totals.physical).toBe(stockBefore+1);
    expect((await orders.get(cod.id)).payments).toEqual(expect.arrayContaining([expect.objectContaining({kind:'capture',provider:'cod',source:'staff'}),expect.objectContaining({kind:'refund',source:'staff'})]));
    await expect(orders.settleCod(failed.id,settled,actor.id)).rejects.toThrow('Record verified COD collection');

    // Sandbox signature and order-state workflow without external network access.
    const environment={...process.env};
    try {
      Object.assign(process.env,{NODE_ENV:'test',COMMERCE_PAYMOB_TEST_ENABLED:'true',PAYMOB_SECRET_KEY:'sk_test_fixture',PAYMOB_PUBLIC_KEY:'pk_test_fixture',
        PAYMOB_HMAC_SECRET:'fixture-signature-secret',PAYMOB_INTEGRATION_ID:'123',PAYMOB_NOTIFICATION_URL:'https://example.invalid/webhook',PAYMOB_REDIRECTION_URL:'https://example.invalid/return'});
      const gatewayInput={...orderInput,requestKey:randomUUID(),items:[{productId:sku,quantity:1,expectedUnitPriceMinor:350000}]};
      const gateway=await orders.create(gatewayInput,actor.id);
      const late=await orders.create({...gatewayInput,requestKey:randomUUID()},actor.id);
      const mismatch=await orders.create({...gatewayInput,requestKey:randomUUID()},actor.id);
      for(const o of [gateway,late,mismatch])await db.query("INSERT INTO commerce_payment_attempts(order_id,provider,provider_order_id,status,amount_minor,actor_id) VALUES($1,'paymob',$2,'checkout_ready',$3,$4)",[o.id,String(o.id+10000000),o.totalMinor,actor.id]);
      const event=(o:typeof gateway,amount=o.totalMinor,txn=o.id+20000000)=>{
        const obj={amount_cents:amount,created_at:'2026-01-01T00:00:00Z',currency:'EGP',error_occured:false,has_parent_transaction:false,id:txn,integration_id:123,is_3d_secure:true,is_auth:false,is_capture:false,is_refunded:false,is_standalone_payment:true,is_voided:false,order:{id:o.id+10000000},owner:5,pending:false,source_data:{pan:'1234',sub_type:'MasterCard',type:'card'},success:true};
        const canonical=[obj.amount_cents,obj.created_at,obj.currency,obj.error_occured,obj.has_parent_transaction,obj.id,obj.integration_id,obj.is_3d_secure,obj.is_auth,obj.is_capture,obj.is_refunded,obj.is_standalone_payment,obj.is_voided,obj.order.id,obj.owner,obj.pending,obj.source_data.pan,obj.source_data.sub_type,obj.source_data.type,obj.success].join('');
        return {body:{type:'TRANSACTION',obj},signature:createHmac('sha512','fixture-signature-secret').update(canonical).digest('hex')};
      };
      const e=event(gateway);
      await expect(orders.paymentWebhook(e.body,'0'.repeat(128))).rejects.toThrow('Invalid payment signature');
      await expect(orders.transition(gateway.id,'confirm',{reference:'manual',amountMinor:gateway.totalMinor},actor.id)).rejects.toThrow('Gateway checkout exists');
      expect(await orders.paymentWebhook(e.body,e.signature)).toEqual({outcome:'captured'});
      expect(await orders.paymentWebhook(e.body,e.signature)).toEqual({outcome:'captured'});
      expect((await orders.get(gateway.id))).toMatchObject({status:'confirmed',paymentStatus:'paid',payments:[{provider:'paymob',kind:'capture',source:'webhook'}]});
      expect((await commerce.get(gateway.reservationReference)).status).toBe('confirmed');
      await db.query("UPDATE commerce_stock_reservations SET expires_at=clock_timestamp()-interval '1 second' WHERE reference=$1",[late.reservationReference]);
      const l=event(late);expect(await orders.paymentWebhook(l.body,l.signature)).toEqual({outcome:'review_expired'});
      expect(await orders.get(late.id)).toMatchObject({status:'expired',paymentStatus:'pending',paymentAttempt:{status:'review'}});
      const w=event(mismatch,mismatch.totalMinor-1);expect(await orders.paymentWebhook(w.body,w.signature)).toEqual({outcome:'review_amount'});
      expect(await orders.get(mismatch.id)).toMatchObject({paymentStatus:'pending',paymentAttempt:{status:'review'}});
      const second=event(gateway,gateway.totalMinor,gateway.id+30000000);expect(await orders.paymentWebhook(second.body,second.signature)).toEqual({outcome:'review_order'});
      await expect(orders.transition(gateway.id,'pack',{},actor.id)).rejects.toThrow('manual reconciliation');
    } finally {process.env=environment;}
  },30000);

  (rehearsal ? it : it.skip)('serves only ready published storefront listings, selected variants, approved media and current sellable stock',async()=>{
    const db=app.get(DataSource),listings=app.get(CommerceListingsService),media=app.get(CommerceMediaService),groups=app.get(CommerceGroupsService);
    const warehouse=app.get(WarehouseService),reservations=app.get(CommerceReservationsService);
    const [target]=await db.query('SELECT current_database() AS database');
    if(target.database!=='kora_test')throw new Error('Unsafe storefront fixture database');
    const old=process.env.COMMERCE_STOREFRONT_ENABLED,tag=randomUUID().slice(0,8),path='/storefront/v1/products';
    try{
      delete process.env.COMMERCE_STOREFRONT_ENABLED;
      await request(app.getHttpServer()).get(path).expect(404);
      process.env.COMMERCE_STOREFRONT_ENABLED='true';
      const [actor]=await db.query('INSERT INTO users(email,password,name,role) VALUES($1,$2,$3,$4) RETURNING id',[tag+'@storefront.example.invalid','fixture','Storefront fixture','admin']);
      const [supplier]=await db.query('INSERT INTO suppliers(name) VALUES($1) RETURNING id',['Private supplier '+tag]);
      const createSku=async(code:string)=>(await db.query('INSERT INTO products(supplier_id,article_number,name,unit_price,size) VALUES($1,$2,$3,10,$4) RETURNING id',[supplier.id,code+'-'+tag,'Internal '+code,'5']))[0].id;
      const sku=await createSku('PUBLIC1'),other=await createSku('PUBLIC2'),unselected=await createSku('PRIVATE'),draft=await createSku('DRAFT'),second=await createSku('SECOND');
      await db.query('UPDATE products SET construction=$1::jsonb WHERE id=$2',[JSON.stringify({PackagingSpecs:{barcodeEan:'4006381333931',barcodeEanFile:{path:'Private barcode file'}}}),sku]);
      await db.query('UPDATE products SET construction=$1::jsonb WHERE id=$2',[JSON.stringify({PackagingSpecs:{barcodeEan:'4006381333932'}}),other]);
      const family=await groups.create({name:'Storefront '+tag});
      for(const [id,size,color] of [[sku,'5','White'],[other,'4','Blue'],[unselected,'3','Red']] as const)
        await groups.setVariant(family.id,id,{expectedGroupId:null,sizeLabel:size,colorLabel:color});
      const [priceList]=await db.query("SELECT id FROM price_lists WHERE code='EG-RETAIL-EGP'");
      for(const [id,amount] of [[sku,319900],[other,299900],[unselected,99900],[draft,129900],[second,109900]])
        await db.query('INSERT INTO product_prices(product_id,price_list_id,amount_minor,created_by_id,updated_by_id) VALUES($1,$2,$3,$4,$4)',[id,priceList.id,amount,actor.id]);
      const [site]=await db.query('INSERT INTO warehouse_sites(code,name) VALUES($1,$2) RETURNING id',['STF-'+tag,'Private warehouse '+tag]);
      const [location]=await db.query("INSERT INTO warehouse_locations(warehouse_id,code,name) VALUES($1,'A','Private location') RETURNING id",[site.id]);
      await db.query('INSERT INTO warehouse_stock(location_id,product_id,quantity) VALUES($1,$2,10),($1,$3,20)',[location.id,sku,other]);
      await warehouse.setChannelAllocation(sku,{expectedRevision:0,online:3,b2b:2,retail:1,buffer:1},actor.id);
      const png=await sharp({create:{width:100,height:100,channels:3,background:'red'}}).png().toBuffer();
      const upload={originalname:'fixture.png',mimetype:'image/png',size:png.length,buffer:png};
      const pixels=Buffer.alloc(64*64*2*4);
      for(let i=0;i<64*64;i++){pixels[i*4]=255;pixels[i*4+3]=255;pixels[(64*64+i)*4+1]=255;pixels[(64*64+i)*4+3]=255;}
      const gif=await sharp(pixels,{raw:{width:64,height:128,channels:4,pageHeight:64}}).gif({delay:[100,200]}).toBuffer();
      const gifUpload={originalname:'fixture.gif',mimetype:'image/gif',size:gif.length,buffer:gif};
      const makeListing=async(kind:'group'|'sku',id:number,ids:number[],suffix:string,publish:boolean,featured:boolean)=>{
        const slug='storefront-'+tag+'-'+suffix;
        const content={en:{name:'Public English '+suffix,description:'Public description',shortDescription:'Short',seoTitle:'SEO',seoDescription:'Description'},
          ar:{name:'اسم عربي '+suffix,description:'وصف المنتج',shortDescription:'وصف',seoTitle:'عنوان',seoDescription:'وصف'}};
        const saved=await listings.save(kind,id,{revision:0,slug,content,category:'lifestyle',featured,sortOrder:0,packedWeightG:null,packedLengthMm:null,packedWidthMm:null,packedHeightMm:null,variantIds:ids},actor.id);
        const listing=saved.listing!;
        const primary=await media.upload(listing.id,listing.revision,actor.id,upload);
        const approved=await media.approve(listing.id,primary.id,{revision:primary.revision,approved:true},actor.id);
        const extra=await media.upload(listing.id,approved.revision,actor.id,upload);
        let revision=extra.revision;
        let modelRotation:string|undefined,skuRotation:string|undefined,unapprovedRotation:string|undefined;
        if(suffix==='family'||suffix==='draft'){
          const main=await media.uploadRotation(listing.id,revision,actor.id,gifUpload,ids[0]);
          modelRotation=main.id;
          revision=(await media.approveRotation(listing.id,main.id,{revision:main.revision,approved:true},actor.id)).revision;
          if(suffix==='family')await db.query('UPDATE catalog_ball_rotations SET product_id=NULL WHERE id=$1',[main.id]);
        }
        if(suffix==='family'){
          const variant=await media.uploadRotation(listing.id,revision,actor.id,gifUpload,sku);
          skuRotation=variant.id;
          revision=(await media.approveRotation(listing.id,variant.id,{revision:variant.revision,approved:true},actor.id)).revision;
          const pending=await media.uploadRotation(listing.id,revision,actor.id,gifUpload,other);
          unapprovedRotation=pending.id;revision=pending.revision;
        }
        if(publish)await listings.transition(kind,id,{revision,state:'published'},actor.id);
        return {slug,listingId:listing.id,image:primary.id,unapproved:extra.id,modelRotation,skuRotation,unapprovedRotation};
      };
      const a=await makeListing('group',family.id,[sku,other],'family',true,true);
      const b=await makeListing('sku',second,[second],'second',true,false);
      const hidden=await makeListing('sku',draft,[draft],'draft',false,false);
      const detail=await request(app.getHttpServer()).get(path+'/'+a.slug).expect(200).expect('Cache-Control','no-store');
      expect(detail.body).toMatchObject({slug:a.slug,market:'EG',locale:'en',name:'Public English family',variants:[
        {productId:sku,size:'5',color:'White',gtin:'4006381333931',price:{amountMinor:319900,currency:'EGP',minorUnitExponent:2,taxInclusive:true},availability:'in_stock'},
        {productId:other,size:'4',color:'Blue',gtin:null,price:{amountMinor:299900,currency:'EGP',minorUnitExponent:2,taxInclusive:true},availability:'out_of_stock'}
      ],media:[{id:a.image,primary:true,path:path+'/'+a.slug+'/media/'+a.image}]});
      expect(Object.keys(detail.body).sort()).toEqual(['slug','market','category','featured','name','description','shortDescription','seoTitle','seoDescription','variants','media','locale','rotation'].sort());
      expect(Object.keys(detail.body.variants[0]).sort()).toEqual(['productId','size','color','gtin','price','availability','maxOrderQuantity','rotation'].sort());
      const rotationPath=(slug:string,id:string|undefined)=>path+'/'+slug+'/rotation/'+id;
      expect(detail.body.rotation).toEqual({id:a.skuRotation,path:rotationPath(a.slug,a.skuRotation),width:64,height:64,columns:2,delays:[100,200]});
      expect(detail.body.variants[0].rotation).toEqual({...detail.body.rotation,id:a.skuRotation,path:rotationPath(a.slug,a.skuRotation)});
      expect(detail.body.variants[1].rotation).toBeUndefined();
      expect((await request(app.getHttpServer()).get(path+'/'+b.slug).expect(200)).body.rotation).toBeUndefined();
      for(const id of [a.skuRotation]){
        await request(app.getHttpServer()).get(rotationPath(a.slug,id)).expect(200).expect('Content-Type',/image\/webp/).expect('Cache-Control','no-store');
        await request(app.getHttpServer()).get(rotationPath(a.slug,id)+'/poster').expect(200).expect('Content-Type',/image\/webp/).expect('Cache-Control','no-store');
      }
      for(const [slug,id] of [[a.slug,a.unapprovedRotation],[a.slug,a.modelRotation],[b.slug,a.skuRotation],[hidden.slug,hidden.modelRotation]] as const){
        await request(app.getHttpServer()).get(rotationPath(slug,id)).expect(404);
        await request(app.getHttpServer()).get(rotationPath(slug,id)+'/poster').expect(404);
      }
      expect(detail.body.variants.map((v:{maxOrderQuantity:number})=>v.maxOrderQuantity)).toEqual([3,0]);
      expect(detail.body.variants).toHaveLength(2);expect(detail.body.media).toHaveLength(1);
      expect(JSON.stringify(detail.body)).not.toContain('Private');
      const ar=await request(app.getHttpServer()).get(path+'/'+a.slug+'?locale=ar').expect(200);
      expect(ar.body.name).toBe('اسم عربي family');
      await db.transaction('REPEATABLE READ',async m=>{
        const spy=jest.spyOn(m,'query');
        const projections=await listings.publishedProjectionsInTransaction(m,[a.slug,b.slug,hidden.slug],'ar');
        expect([...projections.keys()].sort()).toEqual([a.slug,b.slug].sort());
        expect(projections.get(a.slug)).toMatchObject({name:'اسم عربي family'});
        // Listings, variants, approved photos and approved rotation metadata are each batched.
        // Query count must remain constant regardless of the number of listings/SKUs.
        expect(spy).toHaveBeenCalledTimes(4);
        const rotationQueries=spy.mock.calls.filter(([sql])=>typeof sql==='string'&&sql.includes('catalog_ball_rotations'));
        expect(rotationQueries).toHaveLength(1);
        expect(rotationQueries[0][0]).toContain('listing_id=ANY($1::int[])');
        spy.mockRestore();
      });
      // A small bounded concurrent catalog burst checks consistency on the real fixture DB.
      const timings=await Promise.all(Array.from({length:12},async(_,i)=>{
        const start=performance.now(),locale=i%2?'ar':'en';
        const r=await request(app.getHttpServer()).get(path+'?locale='+locale+'&limit=12').expect(200);
        expect(r.body.items.some((x:{slug:string})=>x.slug===a.slug)).toBe(true);
        return performance.now()-start;
      }));
      timings.sort((a,b)=>a-b);
      console.log('S19 local catalog burst: '+timings.length+' requests, p95 '+Math.round(timings[Math.ceil(timings.length*.95)-1])+'ms (synthetic fixture only)');
      const page=await request(app.getHttpServer()).get(path+'?category=lifestyle&limit=1').expect(200);
      expect(page.body.items[0]).toMatchObject({slug:a.slug,price:{minAmountMinor:299900,maxAmountMinor:319900},availability:'in_stock',rotation:detail.body.rotation});
      expect(page.body.nextCursor).toBeTruthy();
      const next=await request(app.getHttpServer()).get(path).query({category:'lifestyle',limit:'1',cursor:page.body.nextCursor}).expect(200);
      expect(next.body.items[0].slug).toBe(b.slug);expect(next.body.nextCursor).toBeNull();
      const feature=await request(app.getHttpServer()).get(path+'?category=lifestyle&featured=true').expect(200);
      expect(feature.body.items.map((x:{slug:string})=>x.slug)).toEqual([a.slug]);
      await request(app.getHttpServer()).get(path+'?locale=fr').expect(400);
      await request(app.getHttpServer()).get(path+'?limit=999').expect(400);
      await request(app.getHttpServer()).get(path+'?cursor=invalid').expect(400);
      await request(app.getHttpServer()).get(path+'/'+a.slug+'/media/'+a.image).expect(200).expect('Content-Type',/image\/webp/).expect('Cache-Control','no-store');
      const derivative=await request(app.getHttpServer()).get(path+'/'+a.slug+'/media/'+a.image+'?w=320').expect(200).expect('Cache-Control','public, no-cache, must-revalidate');
      expect(derivative.headers.etag).toBeDefined();
      await request(app.getHttpServer()).get(path+'/'+a.slug+'/media/'+a.image+'?w=320').set('If-None-Match',derivative.headers.etag).expect(304);
      await request(app.getHttpServer()).get(path+'/'+a.slug+'/media/'+a.image+'?w=321').expect(400);
      await request(app.getHttpServer()).get(path+'/'+a.slug+'/media/'+a.unapproved+'?w=320').expect(404);
      await request(app.getHttpServer()).get(path+'/'+a.slug+'/media/'+a.unapproved).expect(404);
      await request(app.getHttpServer()).get(path+'/'+a.slug+'/media/'+b.image).expect(404);
      await request(app.getHttpServer()).get(path+'/'+hidden.slug).expect(404);
      await request(app.getHttpServer()).get(path+'/'+hidden.slug+'/media/'+hidden.image).expect(404);
      await request(app.getHttpServer()).get('/catalog-media/'+a.listingId+'/'+a.image+'/image').expect(401);
      const reservation=tag+'-public';
      await reservations.reserve({reference:reservation,items:[{productId:sku,quantity:3}]},actor.id);
      const held=await request(app.getHttpServer()).get(path+'/'+a.slug).expect(200);
      expect(held.body.variants[0]).toMatchObject({availability:'out_of_stock',maxOrderQuantity:0});
      await db.query("UPDATE commerce_stock_reservations SET expires_at=clock_timestamp()-interval '1 second' WHERE reference=$1",[reservation]);
      expect((await request(app.getHttpServer()).get(path+'/'+a.slug).expect(200)).body.variants[0]).toMatchObject({availability:'in_stock',maxOrderQuantity:3});
      // B2B allocations and unallocated physical stock cannot make a SKU available online.
      expect((await warehouse.productAvailability(other)).reservation.onlineAvailable).toBe(0);
      // Phase 2.8: guest checkout uses the same published SKUs, price list and stock allocation.
      const checkoutPath='/storefront/v1/checkout',oldCheckout=process.env.COMMERCE_CHECKOUT_ENABLED;
      const oldEmail=process.env.COMMERCE_ORDER_EMAIL_ENABLED,oldShipping=process.env.COMMERCE_SHIPPING_EMAIL_ENABLED,oldPromotions=process.env.COMMERCE_PROMOTIONS_ENABLED,oldBundles=process.env.COMMERCE_BUNDLES_ENABLED;
      const guest=app.get(GuestCheckoutService),orderService=app.get(CommerceOrdersService);
      const sandbox=jest.spyOn(orderService,'guestPaymobAvailable').mockReturnValue(false);
      const verify=jest.spyOn(app.get(TurnstileVerifier),'verify').mockImplementation(async token=>{
        if(token!=='fixture-proof')throw new Error('Rejected fixture challenge');
      });
      try{
        delete process.env.COMMERCE_CHECKOUT_ENABLED;
        await request(app.getHttpServer()).get(checkoutPath+'/governorates').expect(404);
        process.env.COMMERCE_CHECKOUT_ENABLED='true';
        process.env.COMMERCE_ORDER_EMAIL_ENABLED='true';
        process.env.COMMERCE_SHIPPING_EMAIL_ENABLED='true';
        process.env.COMMERCE_PROMOTIONS_ENABLED='true';
        const governorate='Guest '+tag;
        await orderService.saveShippingRate({governorate,rateMinor:5000,freeFromMinor:600000,active:true,revision:0},actor.id);
        expect((await request(app.getHttpServer()).get(checkoutPath+'/governorates').expect(200)).body.governorates).toContain(governorate);
        const item={slug:a.slug,productId:sku,quantity:1};
        const cart={items:[item],governorate};
        const quote=await request(app.getHttpServer()).post(checkoutPath+'/quote').send(cart).expect(201);
        expect(quote.body).toMatchObject({subtotalMinor:319900,shippingMinor:5000,totalMinor:324900,lines:[{name:'Public English family',productId:sku,unitPriceMinor:319900}]});
        expect((await guest.quote({...cart,items:[{...item,quantity:2}]})).shippingMinor).toBe(0);
        await expect(guest.quote({...cart,items:[{...item,productId:unselected}]})).rejects.toThrow('unavailable');
        await expect(guest.quote({...cart,items:[{...item,quantity:4}]})).rejects.toThrow('unavailable');
        await expect(guest.quote({...cart,governorate:'No shipping '+tag})).rejects.toThrow('No active shipping rate');
        const session=await request(app.getHttpServer()).post(checkoutPath+'/session').send({turnstileToken:'fixture-proof'}).expect(201);
        expect(session.body.checkoutToken).toMatch(/^[A-Za-z0-9_-]{43}$/);
        expect(verify).toHaveBeenCalledWith('fixture-proof');
        const token='Bearer '+session.body.checkoutToken;
        const body={items:[{...item,expectedUnitPriceMinor:319900}],governorate,customerName:'Fixture Guest',customerPhone:'01098765432',
          customerEmail:'guest@example.invalid',shippingAddress:'123 Fixture Street',shippingCity:'Cairo',paymentMethod:'cod',expectedShippingMinor:5000};
        await request(app.getHttpServer()).get(checkoutPath+'/order').expect(404);
        await expect(guest.create(token,{...body,expectedShippingMinor:0})).rejects.toThrow('Shipping quote changed');
        await expect(guest.create(token,{...body,items:[{...body.items[0],expectedUnitPriceMinor:1}]})).rejects.toThrow('price changed');
        // On failed validation no reservation or order is retained.
        expect((await warehouse.productAvailability(sku)).reservation.onlineAvailable).toBe(3);
        const promoCode='TEST-'+tag.toUpperCase();
        const [promotion]=await db.query(`INSERT INTO commerce_promotions(name,code,kind,value,scope,sku_ids,starts_at,ends_at,max_uses,per_phone,enabled)
          VALUES('Fixture',''||$1,'percent',1000,'sku',ARRAY[$2::int],clock_timestamp()-interval '1 hour',clock_timestamp()+interval '1 hour',1,1,true) RETURNING id`,[promoCode,sku]);
        const offer=await guest.quote({...cart,promotionMode:true,promotionCode:promoCode});
        expect(offer).toMatchObject({discountMinor:31990,totalMinor:292910,promotion:{key:promotion.id+':1',code:promoCode}});
        const promoBody={...body,promotionMode:true,promotionCode:promoCode,expectedPromotionKey:promotion.id+':1',expectedDiscountMinor:31990};
        await expect(guest.create(token,{...promoBody,expectedDiscountMinor:1})).rejects.toThrow('Promotion changed');
        const created=await request(app.getHttpServer()).post(checkoutPath+'/order').set('Authorization',token).send(promoBody).expect(201).expect('Cache-Control','no-store');
        expect(created.body).toMatchObject({status:'confirmed',paymentMethod:'cod',paymentStatus:'pending',totalMinor:292910,reservationExpiresAt:null});
        expect(created.body.lines[0]).toMatchObject({name:'Public English family',quantity:1});
        expect(created.body.customerPhone).toBeUndefined();expect(created.body.shippingAddress).toBeUndefined();expect(created.body.id).toBeUndefined();
        const retry=await guest.create(token,promoBody);
        expect(retry.orderNumber).toBe(created.body.orderNumber);
        expect((await warehouse.productAvailability(sku)).reservation.onlineAvailable).toBe(2);
        await expect(guest.create(token,{...body,customerName:'Changed'})).rejects.toThrow('different details');
        await request(app.getHttpServer()).get(checkoutPath+'/order').set('Authorization','Bearer '+'a'.repeat(43)).expect(404);
        const tracked=await request(app.getHttpServer()).get(checkoutPath+'/order').set('Authorization',token).expect(200);
        expect(tracked.body.orderNumber).toBe(created.body.orderNumber);
        expect(await db.query('SELECT discount_minor FROM commerce_promotion_redemptions WHERE promotion_id=$1',[promotion.id])).toEqual([{discount_minor:31990}]);
        await expect(guest.quote({...cart,promotionMode:true,promotionCode:promoCode})).rejects.toThrow('Promotion unavailable');
        const [linked]=await db.query("SELECT o.id,o.created_by_id,o.reservation_reference,g.token_hash FROM commerce_guest_checkouts g JOIN commerce_orders o ON o.id=g.order_id WHERE o.customer_phone='+201098765432'");
        expect(created.body.confirmationEmailStatus).toBe('queued');
        const jobs=await db.query('SELECT status FROM commerce_guest_order_emails WHERE order_id=$1',[linked.id]);
        expect(jobs).toEqual([{status:'queued'}]);
        const recovery='z'.repeat(43);
        await db.query("UPDATE commerce_guest_order_emails SET status='sent',recovery_hash=$2 WHERE order_id=$1",[linked.id,createHash('sha256').update(recovery).digest('hex')]);
        const recovered=await request(app.getHttpServer()).get(checkoutPath+'/order').set('Authorization','Bearer '+recovery).expect(200);
        expect(recovered.body).toMatchObject({orderNumber:created.body.orderNumber,paymentStartAvailable:false,confirmationEmailStatus:'sent'});
        expect(recovered.body.customerPhone).toBeUndefined();
        expect(recovered.body.customerEmail).toBeUndefined();
        expect(recovered.body.shippingAddress).toBeUndefined();
        expect(linked.created_by_id).toBeNull();expect(linked.token_hash).not.toBe(session.body.checkoutToken);
        expect((await orderService.get(linked.id)).guestOrder).toBe(true);
        expect((await reservations.get(linked.reservation_reference)).status).toBe('confirmed');
        // S16: ownership requires both verified email and the private guest credential.
        const accountPath='/storefront/v1/account',oldAccounts=process.env.COMMERCE_CUSTOMER_ACCOUNTS_ENABLED;
        process.env.COMMERCE_CUSTOMER_ACCOUNTS_ENABLED='true';
        const postAccount=(path:string,cookie?:string)=>{const r=request(app.getHttpServer()).post(accountPath+path).set('Origin','https://korafc.com');return cookie?r.set('Cookie',cookie):r;};
        const seedLink=async(email:string,kind='register')=>{const secret=randomUUID().replace(/-/g,'')+'a'.repeat(11);await db.query("INSERT INTO commerce_customer_challenges(id,email,kind,locale,status,token_hash,expires_at) VALUES($1,$2,$3,'en','sent',$4,clock_timestamp()+interval '30 minutes')",[randomUUID(),email,kind,createHash('sha256').update(secret).digest('hex')]);return secret;};
        const customerPassword='fixture password 123!';
        let ownerCookie='';
        try{
          const secret=await seedLink('guest@example.invalid');
          await request(app.getHttpServer()).post(accountPath+'/complete').set('Origin','https://wrong.example').send({kind:'register',token:secret,password:customerPassword,name:'Guest'}).expect(403);
          const reg=await postAccount('/complete').send({kind:'register',token:secret,password:customerPassword,name:'Guest'}).expect(201);
          ownerCookie=String(reg.headers['set-cookie'][0]).split(';')[0];
          expect(reg.headers['set-cookie'][0]).toContain('HttpOnly');
          expect(reg.body.profile.email).toBe('guest@example.invalid');
          expect(reg.body.token).toBeUndefined();
          await postAccount('/complete').send({kind:'register',token:secret,password:customerPassword,name:'Guest'}).expect(400);
          await postAccount('/orders/claim',ownerCookie).send({orderToken:'x'.repeat(43)}).expect(404);
          await postAccount('/orders/claim',ownerCookie).send({orderToken:recovery}).expect(201);
          await postAccount('/orders/claim',ownerCookie).send({orderToken:recovery}).expect(201);
          const customerOrders=await request(app.getHttpServer()).get(accountPath+'/orders').set('Cookie',ownerCookie).expect(200);
          expect(customerOrders.body.items).toEqual([expect.objectContaining({id:linked.id,orderNumber:created.body.orderNumber})]);
          const other=await seedLink('other@example.invalid');
          const otherReg=await postAccount('/complete').send({kind:'register',token:other,password:customerPassword,name:'Other'}).expect(201);
          const otherCookie=String(otherReg.headers['set-cookie'][0]).split(';')[0];
          await postAccount('/orders/claim',otherCookie).send({orderToken:recovery}).expect(404);
          await request(app.getHttpServer()).get(accountPath+'/orders/'+linked.id).set('Cookie',otherCookie).expect(404);
          await request(app.getHttpServer()).get(accountPath+'/orders/'+linked.id).expect(401);
          const address=await postAccount('/addresses',ownerCookie).send({label:'Home',recipientName:'Guest',phone:'01098765432',governorate,city:'Cairo',address:'123 Fixture Street'}).expect(201);
          expect(address.body[0]).toMatchObject({label:'Home',governorate,revision:1});
          await postAccount('/addresses/remove',otherCookie).send({id:address.body[0].id,revision:1}).expect(409);
          await postAccount('/addresses/remove',ownerCookie).send({id:address.body[0].id,revision:1}).expect(201);
          // S13: authenticated and guest support ownership, staff workflow and note privacy.
          const supportEnv=['COMMERCE_SUPPORT_ENABLED','COMMERCE_BREVO_API_KEY','COMMERCE_ORDER_EMAIL_SENDER','COMMERCE_ORDER_EMAIL_ORIGIN','COMMERCE_ORDER_EMAIL_LINK_TRACKING_DISABLED','COMMERCE_CHECKOUT_TURNSTILE_SECRET'];
          const savedSupportEnv=Object.fromEntries(supportEnv.map(k=>[k,process.env[k]]));
          const worker=jest.spyOn(app.get(SupportNotification),'tick').mockResolvedValue(undefined);
          try{
            Object.assign(process.env,{COMMERCE_SUPPORT_ENABLED:'true',COMMERCE_BREVO_API_KEY:'fixture-no-network',COMMERCE_ORDER_EMAIL_SENDER:'fixture@example.invalid',COMMERCE_ORDER_EMAIL_ORIGIN:'https://test.example.invalid',COMMERCE_ORDER_EMAIL_LINK_TRACKING_DISABLED:'true',COMMERCE_CHECKOUT_TURNSTILE_SECRET:'fixture'});
            const sp='/storefront/v1/support',staff='/commerce-support';
            const adminToken='Bearer '+signJwt({sub:actor.id,email:tag+'@storefront.example.invalid',name:'Fixture',role:'admin',supplierId:null},process.env.JWT_SECRET||'kora_super_secret_jwt_key_2026',120);
            const payload={requestKey:randomUUID(),locale:'en',category:'warranty',subject:'Fixture manufacturing defect',message:'A manufacturing issue',orderId:linked.id};
            await postAccount('/support/tickets',otherCookie).send({...payload,requestKey:randomUUID()}).expect(404);
            const ticket=(await postAccount('/support/tickets',ownerCookie).send(payload).expect(201)).body;
            expect((await postAccount('/support/tickets',ownerCookie).send(payload).expect(201)).body.id).toBe(ticket.id);
            await request(app.getHttpServer()).get(accountPath+'/support/tickets/'+ticket.id).set('Cookie',otherCookie).expect(404);
            await request(app.getHttpServer()).get(staff).expect(401);
            let d=(await request(app.getHttpServer()).get(staff+'/'+ticket.id).set('Authorization',adminToken).expect(200)).body;
            expect(d).toMatchObject({orderId:linked.id,status:'open',category:'warranty'});
            d=(await request(app.getHttpServer()).post(staff+'/'+ticket.id).set('Authorization',adminToken).send({revision:d.revision,assignedTo:actor.id,priority:'high',message:'Private internal investigation',kind:'note',status:'in_progress'}).expect(201)).body;
            const publicTicket=(await request(app.getHttpServer()).get(accountPath+'/support/tickets/'+ticket.id).set('Cookie',ownerCookie).expect(200)).body;
            expect(JSON.stringify(publicTicket)).not.toContain('Private internal investigation');
            expect(publicTicket.assignedTo).toBeUndefined();
            await request(app.getHttpServer()).post(staff+'/'+ticket.id).set('Authorization',adminToken).send({revision:1,status:'resolved'}).expect(409);
            d=(await request(app.getHttpServer()).post(staff+'/'+ticket.id).set('Authorization',adminToken).send({revision:d.revision,message:'Please describe the defect',kind:'staff',status:'waiting_customer'}).expect(201)).body;
            expect(d.firstResponseAt).toBeTruthy();expect(d.emails.some((e:any)=>e.kind==='reply')).toBe(true);
            const reply=(await postAccount('/support/tickets/'+ticket.id+'/reply',ownerCookie).send({message:'More details'}).expect(201)).body;
            expect(reply.status).toBe('open');expect(reply.messages.map((m:any)=>m.kind)).toEqual(['customer','staff','customer']);
            const guestBody={requestKey:randomUUID(),locale:'ar',category:'shipping',subject:'Guest delivery',message:'Where is my order?',name:'Fixture',email:'guest@example.invalid',phone:'01098765432',orderToken:recovery,turnstileToken:'fixture-proof'};
            await request(app.getHttpServer()).post(sp+'/tickets').set('Origin','https://bad.example').send(guestBody).expect(403);
            await request(app.getHttpServer()).post(sp+'/tickets').set('Origin','https://korafc.com').send({...guestBody,email:'wrong@example.invalid'}).expect(404);
            const gt=(await request(app.getHttpServer()).post(sp+'/tickets').set('Origin','https://korafc.com').send(guestBody).expect(201)).body;
            let gd=(await request(app.getHttpServer()).get(staff+'/'+gt.id).set('Authorization',adminToken).expect(200)).body;
            expect(gd).toMatchObject({status:'pending_verification',orderId:linked.id});
            await request(app.getHttpServer()).post(staff+'/'+gt.id).set('Authorization',adminToken).send({revision:gd.revision,message:'Do not send yet',kind:'staff'}).expect(409);
            // Run the real durable email worker with provider I/O mocked; private credential is stored hashed.
            const send=jest.spyOn(supportMailer,'sendOrderEmail').mockResolvedValue({status:'sent',code:'',messageId:'fixture-email'});
            let supportKey:string;
            try{
              for(let i=0;i<6;i++)await SupportNotification.prototype.tick.call(app.get(SupportNotification));
              const verifyMail=send.mock.calls.map(c=>c[1] as {textContent:string}).find(p=>p.textContent.includes('/support-link.html#'));
              expect(verifyMail).toBeDefined();
              supportKey=verifyMail!.textContent.match(/support-link\.html#ar\.([A-Za-z0-9_-]{43})/)![1];
              const [stored]=await db.query('SELECT guest_hash FROM commerce_support_tickets WHERE id=$1',[gt.id]);
              expect(stored.guest_hash).toBe(createHash('sha256').update(supportKey).digest('hex'));
            }finally{send.mockRestore();}
            await request(app.getHttpServer()).post(staff+'/'+gt.id+'/resend-verification').set('Authorization',adminToken).send({}).expect(409);
            await request(app.getHttpServer()).get(sp+'/ticket').set('Authorization','Bearer '+supportKey).expect(403);
            await request(app.getHttpServer()).post(sp+'/verify').set('Origin','https://korafc.com').set('Authorization','Bearer '+supportKey).send({}).expect(201);
            const guestView=(await request(app.getHttpServer()).get(sp+'/ticket').set('Authorization','Bearer '+supportKey).expect(200)).body;expect(guestView.status).toBe('open');expect(guestView.email).toBeUndefined();
            await request(app.getHttpServer()).get(sp+'/ticket').set('Authorization','Bearer '+'x'.repeat(43)).expect(404);
            await request(app.getHttpServer()).get(staff+'/stats').set('Authorization',adminToken).expect(200);
            await request(app.getHttpServer()).get(staff+'?category=warranty').set('Authorization',adminToken).expect(200);
          }finally{worker.mockRestore();for(const k of supportEnv){if(savedSupportEnv[k]===undefined)delete process.env[k];else process.env[k]=savedSupportEnv[k];}}
          const reset=await seedLink('other@example.invalid','reset');
          await postAccount('/complete').send({kind:'reset',token:reset,password:'new fixture password 123'}).expect(201);
          await request(app.getHttpServer()).get(accountPath+'/orders').set('Cookie',otherCookie).expect(401);
          await postAccount('/login').send({email:'other@example.invalid',password:customerPassword}).expect(401);
          await postAccount('/login').send({email:'other@example.invalid',password:'new fixture password 123'}).expect(201);
        }finally{if(oldAccounts===undefined)delete process.env.COMMERCE_CUSTOMER_ACCOUNTS_ENABLED;else process.env.COMMERCE_CUSTOMER_ACCOUNTS_ENABLED=oldAccounts;}
        const secondSession=await guest.session({turnstileToken:'fixture-proof'});
        const token2='Bearer '+secondSession.checkoutToken;
        await expect(guest.create(token2,{...body,customerPhone:'+20 1098765432'})).rejects.toThrow('contact KORA');
        await expect(orderService.transition(linked.id,'out-for-delivery',{},actor.id)).rejects.toThrow('Only dispatched');
        await orderService.transition(linked.id,'pack',{},actor.id);
        await orderService.transition(linked.id,'pack',{},actor.id);
        const shippingJobs=await db.query('SELECT event,status FROM commerce_guest_shipping_emails WHERE order_id=$1',[linked.id]);
        expect(shippingJobs).toEqual([{event:'packed',status:'queued'}]);
        const shippingLink='t'.repeat(43);
        await db.query("UPDATE commerce_guest_shipping_emails SET status='sent',recovery_hash=$2 WHERE order_id=$1 AND event='packed'",[linked.id,createHash('sha256').update(shippingLink).digest('hex')]);
        const shipRecovered=await request(app.getHttpServer()).get(checkoutPath+'/order').set('Authorization','Bearer '+shippingLink).expect(200);
        expect(shipRecovered.body).toMatchObject({orderNumber:created.body.orderNumber,shipmentStatus:'packed',paymentStartAvailable:false});
        expect(shipRecovered.body.shipmentMilestones.packedAt).toBeTruthy();
        expect(shipRecovered.body.customerEmail).toBeUndefined();
        await orderService.transition(linked.id,'cancel',{reason:'Fixture cancelled'},actor.id);
        expect(await db.query("SELECT event FROM commerce_guest_shipping_emails WHERE order_id=$1 AND event='cancelled'",[linked.id])).toEqual([{event:'cancelled'}]);
        expect((await guest.get(token)).status).toBe('cancelled');
        await expect(guest.create(token2,{...body,paymentMethod:'prepaid'})).rejects.toThrow('Online payment is unavailable');
        sandbox.mockReturnValue(true);
        const prepaid=await guest.create(token2,{...body,paymentMethod:'prepaid'});
        expect(prepaid).toMatchObject({status:'awaiting_payment',paymentStatus:'pending',paymentMethod:'prepaid'});
        expect(prepaid.reservationExpiresAt).not.toBeNull();
        const [prepaidRow]=await db.query("SELECT id,reservation_reference FROM commerce_orders WHERE customer_phone='+201098765432' AND payment_method='prepaid'");
        await db.query("UPDATE commerce_stock_reservations SET expires_at=clock_timestamp()-interval '1 second' WHERE reference=$1",[prepaidRow.reservation_reference]);
        expect((await guest.get(token2)).status).toBe('expired');
        expect((await warehouse.productAvailability(sku)).reservation.onlineAvailable).toBe(3);
        await db.query("UPDATE commerce_guest_checkouts SET tracking_expires_at=clock_timestamp()-interval '1 second' WHERE order_id=$1",[linked.id]);
        await expect(guest.get(token)).rejects.toThrow('Checkout not found');
        process.env.COMMERCE_CUSTOMER_ACCOUNTS_ENABLED='true';
        try{await request(app.getHttpServer()).get(accountPath+'/orders/'+linked.id).set('Cookie',ownerCookie).expect(200);}
        finally{if(oldAccounts===undefined)delete process.env.COMMERCE_CUSTOMER_ACCOUNTS_ENABLED;else process.env.COMMERCE_CUSTOMER_ACCOUNTS_ENABLED=oldAccounts;}

        await request(app.getHttpServer()).get(checkoutPath+'/order').set('Authorization','Bearer '+recovery).expect(404);
        await request(app.getHttpServer()).get(checkoutPath+'/order').set('Authorization','Bearer '+shippingLink).expect(404);
        // S19: two distinct guest sessions compete for three available units.
        const concurrentTokens=await Promise.all([guest.session({turnstileToken:'fixture-proof'}),guest.session({turnstileToken:'fixture-proof'})]);
        const concurrentBodies=['01098765435','01098765436'].map(customerPhone=>({...body,customerPhone,items:[{...body.items[0],quantity:2}],expectedShippingMinor:0}));
        const concurrent=await Promise.allSettled(concurrentTokens.map((s,i)=>guest.create('Bearer '+s.checkoutToken,concurrentBodies[i])));
        expect(concurrent.filter(r=>r.status==='fulfilled')).toHaveLength(1);
        expect(concurrent.filter(r=>r.status==='rejected')).toHaveLength(1);
        expect((await warehouse.productAvailability(sku)).reservation.onlineAvailable).toBe(1);
        const winner=concurrent.findIndex(r=>r.status==='fulfilled');
        const replay=await Promise.all([guest.create('Bearer '+concurrentTokens[winner].checkoutToken,concurrentBodies[winner]),guest.create('Bearer '+concurrentTokens[winner].checkoutToken,concurrentBodies[winner])]);
        expect(replay[0].orderNumber).toBe(replay[1].orderNumber);
        const [winningOrder]=await db.query('SELECT id FROM commerce_orders WHERE request_key=(SELECT request_key FROM commerce_guest_checkouts WHERE token_hash=$1)',[createHash('sha256').update(concurrentTokens[winner].checkoutToken).digest('hex')]);
        await orderService.transition(winningOrder.id,'cancel',{reason:'Concurrent order rehearsal'},actor.id);
        expect((await warehouse.productAvailability(sku)).reservation.onlineAvailable).toBe(3);
        // S15: exact SKU bundle, current pricing, atomic inventory and immutable redemption.
        process.env.COMMERCE_BUNDLES_ENABLED='true';
        const bundlePath='/commerce-bundles',merch='/storefront/v1/merchandising';
        const bundleAdmin='Bearer '+signJwt({sub:actor.id,email:tag+'@storefront.example.invalid',name:'Fixture',role:'admin',supplierId:null},process.env.JWT_SECRET||'kora_super_secret_jwt_key_2026',120);
        const config={nameEn:'Two-ball set',nameAr:'مجموعة كرتين',kind:'fixed_price',value:550000,enabled:true,revision:0,components:[{listingId:a.listingId,productId:sku,quantity:2}]};
        await request(app.getHttpServer()).post(bundlePath).send(config).expect(401);
        const bundle=(await request(app.getHttpServer()).post(bundlePath).set('Authorization',bundleAdmin).send(config).expect(201)).body;
        const merchResult=await request(app.getHttpServer()).get(merch+'?locale=ar&slugs='+a.slug).expect(200).expect('Cache-Control','no-store');
        expect(merchResult.body.bundles).toContainEqual(expect.objectContaining({id:bundle.id,name:config.nameAr,priceMinor:550000,maxSets:1,discountMinor:89800}));
        await request(app.getHttpServer()).post(bundlePath+'/related').set('Authorization',bundleAdmin).send({sourceId:a.listingId,targetId:b.listingId,sortOrder:0,enabled:true,revision:0}).expect(201);
        expect((await request(app.getHttpServer()).get(merch+'?slugs='+a.slug).expect(200)).body.related).toEqual([]);
        await db.query('INSERT INTO warehouse_stock(location_id,product_id,quantity) VALUES($1,$2,2)',[location.id,second]);
        await warehouse.setChannelAllocation(second,{expectedRevision:0,online:2,b2b:0,retail:0,buffer:0},actor.id);
        expect((await request(app.getHttpServer()).get(merch+'?slugs='+a.slug).expect(200)).body.related).toMatchObject([{slug:b.slug,priceMinor:109900,quickAdd:{productId:second,maxOrderQuantity:2}}]);
        const bundleCart={...cart,items:[{...item,quantity:2}],promotionMode:true};
        const bundleQuote=await guest.quote(bundleCart);
        expect(bundleQuote).toMatchObject({discountMinor:89800,totalMinor:555000,promotion:{key:'b:'+bundle.id+':1:1',bundle:{sets:1,id:bundle.id}}});
        const bs=await guest.session({turnstileToken:'fixture-proof'}),bt='Bearer '+bs.checkoutToken;
        const bo={...body,customerPhone:'01098765433',items:[{...body.items[0],quantity:2}],promotionMode:true,expectedPromotionKey:bundleQuote.promotion!.key,expectedDiscountMinor:89800};
        await expect(guest.create(bt,{...bo,expectedDiscountMinor:1})).rejects.toThrow('Promotion changed');
        expect((await warehouse.productAvailability(sku)).reservation.onlineAvailable).toBe(3);
        const bundleOrder=await guest.create(bt,bo);
        expect(bundleOrder).toMatchObject({totalMinor:555000,bundle:{nameEn:config.nameEn,sets:1}});
        const [redemption]=await db.query('SELECT order_id,discount_minor,sets FROM commerce_bundle_redemptions WHERE bundle_id=$1',[bundle.id]);
        expect(redemption).toMatchObject({discount_minor:89800,sets:1});
        expect((await warehouse.productAvailability(sku)).reservation.onlineAvailable).toBe(1);
        await orderService.transition(redemption.order_id,'cancel',{reason:'Bundle fixture cancelled'},actor.id);
        expect((await warehouse.productAvailability(sku)).reservation.onlineAvailable).toBe(3);
        await request(app.getHttpServer()).put(bundlePath+'/'+bundle.id).set('Authorization',bundleAdmin).send({...config,revision:1,enabled:false}).expect(200);
        expect((await guest.quote(bundleCart)).discountMinor).toBe(0);
        expect((await guest.get(bt)).bundle).toMatchObject({nameEn:config.nameEn,sets:1});
        const unused=await guest.session({turnstileToken:'fixture-proof'});
        await db.query("UPDATE commerce_guest_checkouts SET expires_at=clock_timestamp()-interval '1 second' WHERE order_id IS NULL");
        await expect(guest.create('Bearer '+unused.checkoutToken,body)).rejects.toThrow('expired');
      }finally{
        verify.mockRestore();
        sandbox.mockRestore();
        if(oldEmail===undefined)delete process.env.COMMERCE_ORDER_EMAIL_ENABLED;else process.env.COMMERCE_ORDER_EMAIL_ENABLED=oldEmail;
        if(oldShipping===undefined)delete process.env.COMMERCE_SHIPPING_EMAIL_ENABLED;else process.env.COMMERCE_SHIPPING_EMAIL_ENABLED=oldShipping;
        if(oldBundles===undefined)delete process.env.COMMERCE_BUNDLES_ENABLED;else process.env.COMMERCE_BUNDLES_ENABLED=oldBundles;
        if(oldPromotions===undefined)delete process.env.COMMERCE_PROMOTIONS_ENABLED;else process.env.COMMERCE_PROMOTIONS_ENABLED=oldPromotions;
        if(oldCheckout===undefined)delete process.env.COMMERCE_CHECKOUT_ENABLED;else process.env.COMMERCE_CHECKOUT_ENABLED=oldCheckout;
      }
      // A stale publication is hidden in all endpoints, even if its status still says published.
      await db.query('DELETE FROM product_prices WHERE product_id=$1 AND price_list_id=$2',[other,priceList.id]);
      await request(app.getHttpServer()).get(path+'/'+a.slug).expect(404);
      await request(app.getHttpServer()).get(path+'/'+a.slug+'/media/'+a.image+'?w=320').set('If-None-Match',derivative.headers.etag).expect(404);
      await request(app.getHttpServer()).get(path+'/'+a.slug+'/media/'+a.image).expect(404);
      await request(app.getHttpServer()).get(rotationPath(a.slug,a.modelRotation)).expect(404);
      await request(app.getHttpServer()).get(rotationPath(a.slug,a.skuRotation)+'/poster').expect(404);
      const stale=await request(app.getHttpServer()).get(path+'?category=lifestyle').expect(200);
      expect(stale.body.items.map((x:{slug:string})=>x.slug)).toEqual([b.slug]);
      const current=await listings.get('sku',second);
      await listings.transition('sku',second,{revision:current.listing!.revision,state:'archived'},actor.id);
      await request(app.getHttpServer()).get(path+'/'+b.slug).expect(404);
      await request(app.getHttpServer()).get(path+'/'+b.slug+'/media/'+b.image).expect(404);
      await request(app.getHttpServer()).post(path).send({}).expect(404);
    }finally{
      if(old===undefined)delete process.env.COMMERCE_STOREFRONT_ENABLED;else process.env.COMMERCE_STOREFRONT_ENABLED=old;
    }
  },30000);

  afterEach(async () => {
    await app.close();
  });
});
