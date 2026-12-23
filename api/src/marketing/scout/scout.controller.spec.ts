import { INestApplication, ValidationPipe } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import { AuthGuard } from '../../auth/auth.guard';
import { ScoutController } from './scout.controller';
import { ScoutService } from './scout.service';

describe('scout API authorization', () => {
  let app: INestApplication;
  let role = 'admin';
  const service = {snapshot:jest.fn(()=>({})), start:jest.fn(()=>({id:1})), updateSettings:jest.fn(), importCandidate:jest.fn(),dismiss:jest.fn()};
  beforeAll(async () => {
    const moduleRef = await Test.createTestingModule({controllers:[ScoutController],providers:[{provide:ScoutService,useValue:service}]})
      .overrideGuard(AuthGuard).useValue({canActivate:ctx => {ctx.switchToHttp().getRequest().user={role,permissions:{marketing:true}};return true;}}).compile();
    app = moduleRef.createNestApplication();
    app.useGlobalPipes(new ValidationPipe({whitelist:true,transform:true}));
    await app.init();
  });
  afterAll(() => app.close());
  it.each(['employee','accountant','supplier'])('requires admin for budget, execution and review (%s)', async actor => {
    role=actor;
    await request(app.getHttpServer()).get('/marketing/scout').expect(403);
    await request(app.getHttpServer()).put('/marketing/scout/settings').send({}).expect(403);
    await request(app.getHttpServer()).post('/marketing/scout/runs').send({}).expect(403);
    await request(app.getHttpServer()).post('/marketing/scout/candidates/1/import').send({}).expect(403);
  });
  it('accepts admin run and rejects invalid settings/confirmation', async () => {
    role='admin';
    await request(app.getHttpServer()).post('/marketing/scout/runs').expect(201);
    await request(app.getHttpServer()).put('/marketing/scout/settings').send({monthlyBudgetCents:-1}).expect(400);
    await request(app.getHttpServer()).post('/marketing/scout/candidates/1/import').send({name:'Creator',country:'egypt'}).expect(400);
    expect(service.start).toHaveBeenCalledTimes(1);
  });
});
