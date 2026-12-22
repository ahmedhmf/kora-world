import { INestApplication, ValidationPipe } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import { AuthGuard } from '../../auth/auth.guard';
import { QualificationController } from './qualification.controller';
import { QualificationService } from './qualification.service';

describe('qualification and outreach HTTP access',()=>{
  let app:INestApplication;
  let actor:{role:string;permissions?:{marketing:boolean};sub:number};
  const service={list:jest.fn(()=>({items:[]})),detail:jest.fn(),assess:jest.fn(),createDraft:jest.fn(()=>({id:1})),editDraft:jest.fn(),action:jest.fn()};
  beforeAll(async()=>{
    const mod=await Test.createTestingModule({controllers:[QualificationController],providers:[{provide:QualificationService,useValue:service}]})
      .overrideGuard(AuthGuard).useValue({canActivate:ctx=>{ctx.switchToHttp().getRequest().user=actor;return true;}}).compile();
    app=mod.createNestApplication();app.useGlobalPipes(new ValidationPipe({whitelist:true,transform:true}));await app.init();
  });
  afterAll(()=>app.close());
  it.each([{role:'supplier',sub:1},{role:'accountant',sub:1},{role:'accountant',permissions:{marketing:false},sub:1}])('denies unauthorized users %j',async user=>{
    actor=user;
    await request(app.getHttpServer()).get('/marketing/qualification').expect(403);
    await request(app.getHttpServer()).post('/marketing/qualification/1/outreach').send({}).expect(403);
  });
  it.each([{role:'admin',sub:1},{role:'employee',sub:2},{role:'accountant',permissions:{marketing:true},sub:3}])('permits authorized marketing roles %j',async user=>{
    actor=user;
    await request(app.getHttpServer()).get('/marketing/qualification?limit=5').expect(200);
    await request(app.getHttpServer()).post('/marketing/qualification/1/outreach').send({language:'ar',channel:'instagram',purpose:'initial',offer:'both'}).expect(201);
    expect(service.createDraft).toHaveBeenLastCalledWith(1,expect.objectContaining({language:'ar'}),user.sub);
  });
  it('rejects invalid score and outreach action revision',async()=>{
    actor={role:'admin',sub:1};
    await request(app.getHttpServer()).put('/marketing/qualification/1').send({relevance:8}).expect(400);
    await request(app.getHttpServer()).post('/marketing/qualification/1/outreach/2/sent').send({revision:0}).expect(400);
  });
});
