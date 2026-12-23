import { INestApplication, ValidationPipe } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import { AuthGuard } from '../../auth/auth.guard';
import { CampaignController } from './campaign.controller';
import { CampaignService } from './campaign.service';

describe('Campaign API authorization',()=>{
  let app:INestApplication;
  let user:{sub:number;role:string;permissions?:Record<string,boolean>};
  const svc={list:jest.fn(async()=>({items:[]})),inventory:jest.fn(async()=>[]),giftAction:jest.fn(async()=>({})),saveGift:jest.fn(async()=>({}))};
  const input={participantId:1,shippingMinor:0,lines:[{warehouseId:1,locationId:1,productId:1,quantity:1,unitCostMinor:100}]};
  beforeAll(async()=>{
    const moduleRef=await Test.createTestingModule({controllers:[CampaignController],providers:[{provide:CampaignService,useValue:svc}]})
      .overrideGuard(AuthGuard).useValue({canActivate:ctx=>{ctx.switchToHttp().getRequest().user=user;return true;}}).compile();
    app=moduleRef.createNestApplication();
    app.useGlobalPipes(new ValidationPipe({whitelist:true,transform:true}));
    await app.init();
  });
  afterAll(async()=>app.close());
  beforeEach(()=>{user={sub:1,role:'employee'};jest.clearAllMocks();});
  it.each(['supplier','accountant'])('denies %s without marketing access',async role=>{
    user.role=role;
    await request(app.getHttpServer()).get('/marketing/campaigns').expect(403);
  });
  it('allows employee listing and draft preparation but not approval or dispatch',async()=>{
    await request(app.getHttpServer()).get('/marketing/campaigns').expect(200);
    await request(app.getHttpServer()).post('/marketing/campaigns/1/gifts').send(input).expect(201);
    await request(app.getHttpServer()).post('/marketing/campaigns/1/gifts/2/approve').expect(403);
    await request(app.getHttpServer()).post('/marketing/campaigns/1/gifts/2/dispatch').send({}).expect(403);
  });
  it('requires warehouse view permission for accountant stock selection and draft writes',async()=>{
    user={sub:1,role:'accountant',permissions:{marketing:true,warehouseView:false}};
    await request(app.getHttpServer()).get('/marketing/campaigns').expect(200);
    await request(app.getHttpServer()).get('/marketing/campaigns/inventory').expect(403);
    await request(app.getHttpServer()).post('/marketing/campaigns/1/gifts').send(input).expect(403);
    user.permissions!.warehouseView=true;
    await request(app.getHttpServer()).get('/marketing/campaigns/inventory').expect(200);
    await request(app.getHttpServer()).post('/marketing/campaigns/1/gifts').send(input).expect(201);
    await request(app.getHttpServer()).post('/marketing/campaigns/1/gifts/2/approve').expect(403);
  });
  it('allows admin dispatch with validated tracking reference',async()=>{
    user.role='admin';
    await request(app.getHttpServer()).post('/marketing/campaigns/1/gifts/2/dispatch').send({trackingReference:'ref'}).expect(201);
    expect(svc.giftAction).toHaveBeenCalledWith(1,2,'dispatch',1,expect.objectContaining({trackingReference:'ref'}));
  });
  it('rejects malformed gift lines',async()=>{
    await request(app.getHttpServer()).post('/marketing/campaigns/1/gifts').send({...input,lines:[{...input.lines[0],quantity:0}]}).expect(400);
    expect(svc.saveGift).not.toHaveBeenCalled();
  });
});
