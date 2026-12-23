import { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import { AuthGuard } from '../../auth/auth.guard';
import { AffiliateController } from './affiliate.controller';
import { AffiliateService } from './affiliate.service';

describe('Affiliate permissions',()=>{
 let app:INestApplication;
 let user:{sub:number;role:string;permissions?:Record<string,boolean>};
 const service={summary:jest.fn(async()=>[]),orders:jest.fn(async()=>({items:[]})),save:jest.fn(async()=>[]),cost:jest.fn(async()=>[])};
 beforeAll(async()=>{
  const module=await Test.createTestingModule({controllers:[AffiliateController],providers:[{provide:AffiliateService,useValue:service}]})
    .overrideGuard(AuthGuard).useValue({canActivate:ctx=>{ctx.switchToHttp().getRequest().user=user;return true;}}).compile();
  app=module.createNestApplication();await app.init();
 });
 afterAll(async()=>app.close());
 beforeEach(()=>{user={sub:1,role:'employee'};jest.clearAllMocks();});
 it.each(['supplier','accountant'])('denies unauthorized %s',async role=>{
  user.role=role;await request(app.getHttpServer()).get('/marketing/affiliates/1').expect(403);
 });
 it('allows employee and opt-in accountant reports but denies rate and cost writes',async()=>{
  for(const actor of [{sub:1,role:'employee'},{sub:1,role:'accountant',permissions:{marketing:true}}]){
   user=actor;await request(app.getHttpServer()).get('/marketing/affiliates/1').expect(200);
   await request(app.getHttpServer()).get('/marketing/affiliates/1/2/orders').expect(200);
   await request(app.getHttpServer()).put('/marketing/affiliates/1/code').send({}).expect(403);
   await request(app.getHttpServer()).put('/marketing/affiliates/1/orders/3/cost').send({directCostMinor:0}).expect(403);
  }
  expect(service.save).not.toHaveBeenCalled();expect(service.cost).not.toHaveBeenCalled();
 });
 it('allows admin cost updates and passes actor',async()=>{
  user.role='admin';await request(app.getHttpServer()).put('/marketing/affiliates/1/orders/3/cost').send({directCostMinor:100}).expect(200);
  expect(service.cost).toHaveBeenCalledWith(1,3,100,1);
 });
});
