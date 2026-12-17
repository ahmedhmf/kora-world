import { INestApplication, ValidationPipe } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { ConfigService } from '@nestjs/config';
import { DataSource } from 'typeorm';
import request from 'supertest';
import sharp from 'sharp';
import { signJwt } from '../src/auth/crypto-auth.helper';
import { CommercePricingController } from '../src/commerce-pricing/commerce-pricing.controller';
import { CommercePricingService } from '../src/commerce-pricing/commerce-pricing.service';
import { B2bPricingController } from '../src/commerce-pricing/b2b-pricing.controller';
import { B2bPricingService } from '../src/commerce-pricing/b2b-pricing.service';
import { CommerceGroupsController } from '../src/commerce-groups/commerce-groups.controller';
import { CommerceGroupsService } from '../src/commerce-groups/commerce-groups.service';
import { CommerceListingsController } from '../src/commerce-listings/commerce-listings.controller';
import { CommerceListingsService } from '../src/commerce-listings/commerce-listings.service';
import { CommerceMediaController } from '../src/commerce-media/commerce-media.controller';
import { CommerceMediaService } from '../src/commerce-media/commerce-media.service';
import { CommerceOrdersController } from '../src/commerce-orders/commerce-orders.controller';
import { CommerceOrdersService } from '../src/commerce-orders/commerce-orders.service';
import { CommerceReservationsController } from '../src/warehouse/commerce-reservations.controller';
import { CommerceReservationsService } from '../src/warehouse/commerce-reservations.service';
import { WarehouseController } from '../src/warehouse/warehouse.controller';
import { WarehouseService } from '../src/warehouse/warehouse.service';
import { sanitizeImage } from '../src/commerce-media/catalog-image';

describe('Commerce catalog HTTP contracts',()=>{
  let app:INestApplication;
  let png:Buffer;
  let webp:Buffer;
  const secret='isolated-commerce-http-test-key';
  const id='11111111-1111-4111-8111-111111111111';
  const actors=['admin','employee','supplier','accountant','accountant','accountant'];
  // Actual AuthGuard and RolesGuard run; user lookup and unrelated persistence are mocked.
  const jwt=(sub:number)=>'Bearer '+signJwt({sub,role:'admin',name:'Fixture',email:'fixture@example.invalid'} as Parameters<typeof signJwt>[0],secret,60);
  const warehouse={productAvailability:jest.fn().mockResolvedValue({productId:1,totals:{available:10},warehouses:[]}),setChannelAllocation:jest.fn().mockResolvedValue({productId:1,allocation:{revision:1}})};
  const reservations={reserve:jest.fn().mockResolvedValue({status:'held'}),get:jest.fn().mockResolvedValue({status:'held'}),transition:jest.fn().mockResolvedValue({status:'confirmed'})};
  const orders={settleCod:jest.fn().mockResolvedValue({id:1}),startCheckout:jest.fn().mockResolvedValue({checkoutUrl:'https://example.invalid'}),shippingRates:jest.fn().mockResolvedValue([]),saveShippingRate:jest.fn().mockResolvedValue([]),shippingQuote:jest.fn().mockResolvedValue({shippingMinor:0}),list:jest.fn().mockResolvedValue({orders:[]}),get:jest.fn().mockResolvedValue({id:1}),create:jest.fn().mockResolvedValue({id:1}),transition:jest.fn().mockResolvedValue({id:1})};
  const pricing={list:jest.fn().mockResolvedValue([]),set:jest.fn().mockResolvedValue({amountMinor:319900})};
  const b2b={list:jest.fn().mockResolvedValue([]),set:jest.fn().mockResolvedValue({amountMinor:210000})};
  const groups={list:jest.fn().mockResolvedValue([])};
  const listings={get:jest.fn().mockResolvedValue({listing:null}),transition:jest.fn().mockResolvedValue({listing:{state:'published'}})};
  const media={
    upload:jest.fn(async (_id:number,_rev:number,_user:number,file:Parameters<typeof sanitizeImage>[0])=>{
      const image=await sanitizeImage(file); return {id,revision:2,width:image.width};
    }),
    image:jest.fn(async()=>webp),
    approve:jest.fn().mockResolvedValue({revision:2}),
  };
  beforeAll(async()=>{
    png=await sharp({create:{width:100,height:100,channels:3,background:'red'}}).png().toBuffer();
    webp=(await sanitizeImage({originalname:'fixture.png',mimetype:'image/png',size:png.length,buffer:png})).data;
    const module=await Test.createTestingModule({
      controllers:[CommercePricingController,B2bPricingController,CommerceGroupsController,CommerceListingsController,CommerceMediaController,WarehouseController,CommerceReservationsController,CommerceOrdersController],
      providers:[
        {provide:ConfigService,useValue:{get:(key:string)=>key==='JWT_SECRET'?secret:undefined}},
        {provide:DataSource,useValue:{getRepository:()=>({findOne:async(args:{where:{id:number}})=>{
          const sub=args.where.id;const role=actors[sub-1];
          return role?{id:sub,role,name:'Fixture',email:'fixture@example.invalid',permissions:{products:true,warehouseView:sub!==5,warehouseModify:sub!==6}}:null;
        }})}},
        {provide:CommercePricingService,useValue:pricing},{provide:B2bPricingService,useValue:b2b},
        {provide:CommerceGroupsService,useValue:groups},{provide:CommerceListingsService,useValue:listings},
        {provide:CommerceMediaService,useValue:media},
        {provide:WarehouseService,useValue:warehouse},{provide:CommerceReservationsService,useValue:reservations},{provide:CommerceOrdersService,useValue:orders},
      ],
    }).compile();
    app=module.createNestApplication();
    app.useGlobalPipes(new ValidationPipe({whitelist:true,transform:true}));
    await app.init();
  });
  afterAll(async()=>{await app?.close();});
  it.each(['/products/1/retail-prices','/products/1/b2b-prices','/product-groups','/store-listings/sku/1','/catalog-media/1/'+id+'/image'])('requires authentication and denies supplier/accountant access: %s',async(path)=>{
    await request(app.getHttpServer()).get(path).expect(401);
    await request(app.getHttpServer()).get(path).set('Authorization',jwt(3)).expect(403);
    await request(app.getHttpServer()).get(path).set('Authorization',jwt(4)).expect(403);
    await request(app.getHttpServer()).get(path).set('Authorization',jwt(2)).expect(200);
  });
  it('enforces existing warehouse-view permission for SKU availability',async()=>{
    const path='/warehouses/products/1/availability';
    await request(app.getHttpServer()).get(path).expect(401);
    await request(app.getHttpServer()).get(path).set('Authorization',jwt(3)).expect(403);
    await request(app.getHttpServer()).get(path).set('Authorization',jwt(4)).expect(200);
    await request(app.getHttpServer()).get(path).set('Authorization',jwt(5)).expect(403);
    await request(app.getHttpServer()).get(path).set('Authorization',jwt(2)).expect(200);
  });
  it('requires warehouse-modify access and forwards draft revision and actor for allocation edits',async()=>{
    const path='/warehouses/products/7/allocations';
    const dto={expectedRevision:0,online:12,b2b:3,retail:4,buffer:5};
    await request(app.getHttpServer()).put(path).send(dto).expect(401);
    await request(app.getHttpServer()).put(path).set('Authorization',jwt(3)).send(dto).expect(403);
    await request(app.getHttpServer()).put(path).set('Authorization',jwt(6)).send(dto).expect(403);
    await request(app.getHttpServer()).put(path).set('Authorization',jwt(2)).send(dto).expect(200);
    expect(warehouse.setChannelAllocation).toHaveBeenLastCalledWith(7,dto,2);
    await request(app.getHttpServer()).put(path).set('Authorization',jwt(4)).send(dto).expect(200);
    expect(warehouse.setChannelAllocation).toHaveBeenLastCalledWith(7,dto,4);
  });
  it('protects reservation lifecycle using existing warehouse permissions',async()=>{
    const path='/commerce-reservations',dto={reference:'test',items:[{productId:7,quantity:2}]};
    await request(app.getHttpServer()).post(path).send(dto).expect(401);
    await request(app.getHttpServer()).post(path).set('Authorization',jwt(3)).send(dto).expect(403);
    await request(app.getHttpServer()).post(path).set('Authorization',jwt(6)).send(dto).expect(403);
    await request(app.getHttpServer()).post(path).set('Authorization',jwt(2)).send(dto).expect(201);
    expect(reservations.reserve).toHaveBeenLastCalledWith(dto,2);
    await request(app.getHttpServer()).get(path+'/test').set('Authorization',jwt(5)).expect(403);
    await request(app.getHttpServer()).get(path+'/test').set('Authorization',jwt(4)).expect(200);
    await request(app.getHttpServer()).post(path+'/test/confirm').set('Authorization',jwt(1)).expect(201);
    expect(reservations.transition).toHaveBeenLastCalledWith('test','confirm',1);
  });
  it('restricts order customer data and manual payment actions',async()=>{
    await request(app.getHttpServer()).get('/online-orders').expect(401);
    await request(app.getHttpServer()).get('/online-orders/1').set('Authorization',jwt(3)).expect(403);
    await request(app.getHttpServer()).get('/online-orders').set('Authorization',jwt(4)).expect(403);
    await request(app.getHttpServer()).get('/online-orders/1').set('Authorization',jwt(2)).expect(200);
    await request(app.getHttpServer()).post('/online-orders/1/confirm').set('Authorization',jwt(2)).send({reference:'PAY',amountMinor:100}).expect(403);
    await request(app.getHttpServer()).post('/online-orders/1/refund-cancel').set('Authorization',jwt(2)).send({}).expect(403);
    await request(app.getHttpServer()).post('/online-orders/1/confirm').set('Authorization',jwt(1)).send({reference:'PAY',amountMinor:100}).expect(201);
    expect(orders.transition).toHaveBeenLastCalledWith(1,'confirm',{reference:'PAY',amountMinor:100},1);
  });
  it('restricts shipping rate changes and refund recording to administrators',async()=>{
    await request(app.getHttpServer()).get('/online-orders/shipping/rates').set('Authorization',jwt(3)).expect(403);
    await request(app.getHttpServer()).get('/online-orders/shipping/rates').set('Authorization',jwt(2)).expect(200);
    await request(app.getHttpServer()).post('/online-orders/shipping/rates').set('Authorization',jwt(2)).send({}).expect(403);
    await request(app.getHttpServer()).post('/online-orders/shipping/rates').set('Authorization',jwt(1)).send({}).expect(201);
    await request(app.getHttpServer()).post('/online-orders/1/cod-settlement').set('Authorization',jwt(2)).send({}).expect(403);
    await request(app.getHttpServer()).post('/online-orders/1/cod-settlement').set('Authorization',jwt(1)).send({}).expect(201);
    await request(app.getHttpServer()).post('/online-orders/1/test-checkout').set('Authorization',jwt(2)).send({}).expect(403);
    await request(app.getHttpServer()).post('/online-orders/1/refund-return').set('Authorization',jwt(2)).send({}).expect(403);
    await request(app.getHttpServer()).post('/online-orders/1/dispatch').set('Authorization',jwt(2)).send({courier:'Fixture',trackingNumber:'123'}).expect(201);
    expect(orders.transition).toHaveBeenLastCalledWith(1,'dispatch',{courier:'Fixture',trackingNumber:'123'},2);
  });
  it('returns the requested SKU availability to staff',async()=>{
    await request(app.getHttpServer()).get('/warehouses/products/7/availability').set('Authorization',jwt(1)).expect(200);
    expect(warehouse.productAvailability).toHaveBeenCalledWith(7);
    await request(app.getHttpServer()).get('/warehouses/products/not-a-number/availability').set('Authorization',jwt(1)).expect(400);
  });
  it('passes staff identity and exact price units to both pricing services',async()=>{
    await request(app.getHttpServer()).put('/products/1/retail-prices/2').set('Authorization',jwt(2)).send({amountMinor:319900}).expect(200);
    expect(pricing.set).toHaveBeenCalledWith(1,2,{amountMinor:319900},2);
    await request(app.getHttpServer()).put('/products/1/b2b-prices/2/bulk').set('Authorization',jwt(2)).send({amountMinor:210000}).expect(200);
    expect(b2b.set).toHaveBeenCalledWith(1,2,'bulk',{amountMinor:210000},2);
  });
  it('blocks employee publishing and media approval, allows administrator',async()=>{
    await request(app.getHttpServer()).put('/store-listings/sku/1/state').set('Authorization',jwt(2)).send({state:'published',revision:1}).expect(403);
    await request(app.getHttpServer()).put('/store-listings/sku/1/state').set('Authorization',jwt(1)).send({state:'published',revision:1}).expect(200);
    await request(app.getHttpServer()).put('/catalog-media/1/'+id+'/approval').set('Authorization',jwt(2)).send({revision:1,approved:true}).expect(403);
    await request(app.getHttpServer()).put('/catalog-media/1/'+id+'/approval').set('Authorization',jwt(1)).send({revision:1,approved:true}).expect(200);
  });
  it('accepts real multipart image with revision and rejects invalid image content',async()=>{
    const r=await request(app.getHttpServer()).post('/catalog-media/1/upload').set('Authorization',jwt(2)).field('revision','1').attach('file',png,{filename:'fixture.png',contentType:'image/png'}).expect(201);
    expect(r.body).toMatchObject({revision:2,width:100});
    await request(app.getHttpServer()).post('/catalog-media/1/upload').set('Authorization',jwt(2)).field('revision','1').attach('file',Buffer.from('<html>bad</html>'),{filename:'fixture.png',contentType:'image/png'}).expect(400);
  });
  it('serves approved-format bytes with private no-store and nosniff headers',async()=>{
    const r=await request(app.getHttpServer()).get('/catalog-media/1/'+id+'/image').set('Authorization',jwt(1)).expect(200).expect('Content-Type',/image\/webp/).expect('Cache-Control','private, no-store').expect('X-Content-Type-Options','nosniff');
    expect(Buffer.compare(r.body,webp)).toBe(0);
  });
});
