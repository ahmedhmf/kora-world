import { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import { AuthGuard } from '../../auth/auth.guard';
import { CommandCenterController } from './command-center.controller';
import { CommandCenterService } from './command-center.service';

describe('Command Center access',()=>{
  let app:INestApplication;
  let user:{sub:number;role:string;permissions?:Record<string,boolean>};
  const svc={overview:jest.fn(async(admin:boolean)=>({scout:admin?{pending:1}:null}))};
  beforeAll(async()=>{
    const moduleRef=await Test.createTestingModule({controllers:[CommandCenterController],providers:[{provide:CommandCenterService,useValue:svc}]})
      .overrideGuard(AuthGuard).useValue({canActivate:ctx=>{ctx.switchToHttp().getRequest().user=user;return true;}}).compile();
    app=moduleRef.createNestApplication();await app.init();
  });
  afterAll(async()=>app.close());
  beforeEach(()=>{user={sub:1,role:'employee'};jest.clearAllMocks();});
  it.each([{role:'supplier'},{role:'accountant'},{role:'accountant',permissions:{marketing:false}}])('denies unauthorized actor %j',async actor=>{
    user={sub:1,...actor};
    await request(app.getHttpServer()).get('/marketing/command-center').expect(403);
    expect(svc.overview).not.toHaveBeenCalled();
  });
  it.each([{role:'employee'},{role:'accountant',permissions:{marketing:true}}])('allows marketing access but excludes Scout even with query injection %j',async actor=>{
    user={sub:1,...actor};
    await request(app.getHttpServer()).get('/marketing/command-center?admin=true').expect(200).expect('Cache-Control','no-store').expect({scout:null});
    expect(svc.overview).toHaveBeenCalledWith(false);
  });
  it('includes Scout for admin and exposes no write route',async()=>{
    user.role='admin';
    await request(app.getHttpServer()).get('/marketing/command-center').expect(200).expect({scout:{pending:1}});
    expect(svc.overview).toHaveBeenCalledWith(true);
    await request(app.getHttpServer()).post('/marketing/command-center').send({}).expect(404);
  });
});
