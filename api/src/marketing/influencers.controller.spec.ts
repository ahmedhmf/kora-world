import { INestApplication, ValidationPipe } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import { AuthGuard } from '../auth/auth.guard';
import { InfluencersController } from './influencers.controller';
import { InfluencersService } from './influencers.service';

describe('Influencer API authorization and validation', () => {
  let app: INestApplication;
  let user: { role: string; permissions?: { marketing: boolean } };
  const service = {
    findAll: jest.fn(async (_query: unknown) => ({ items: [], total: 0 })),
    findOne: jest.fn(), save: jest.fn(async (dto: unknown) => dto),
    remove: jest.fn(async () => undefined),
  };

  beforeAll(async () => {
    const moduleRef = await Test.createTestingModule({
      controllers: [InfluencersController],
      providers: [{ provide: InfluencersService, useValue: service }],
    }).overrideGuard(AuthGuard).useValue({
      canActivate: context => {
        context.switchToHttp().getRequest().user = user;
        return true;
      },
    }).compile();
    app = moduleRef.createNestApplication();
    app.useGlobalPipes(new ValidationPipe({ whitelist: true, transform: true }));
    await app.init();
  });

  afterAll(async () => app.close());

  beforeEach(() => {
    user = { role: 'employee' };
    jest.clearAllMocks();
  });

  it.each([{ role: 'supplier' }, { role: 'accountant' }, { role: 'accountant', permissions: { marketing: false } }])(
    'denies all routes for unauthorized role %j', async actor => {
      user = actor;
      await request(app.getHttpServer()).get('/marketing/influencers').expect(403);
      await request(app.getHttpServer()).get('/marketing/influencers/1').expect(403);
      await request(app.getHttpServer()).post('/marketing/influencers').send({}).expect(403);
      await request(app.getHttpServer()).put('/marketing/influencers/1').send({}).expect(403);
      await request(app.getHttpServer()).delete('/marketing/influencers/1').expect(403);
      expect(service.save).not.toHaveBeenCalled();
      expect(service.findAll).not.toHaveBeenCalled();
    },
  );

  it.each([{ role: 'admin' }, { role: 'employee' }, { role: 'accountant', permissions: { marketing: true } }])(
    'allows authorized role %j and transforms filters', async actor => {
      user = actor;
      await request(app.getHttpServer()).get('/marketing/influencers?limit=5&minFollowers=0').expect(200);
      expect(service.findAll).toHaveBeenCalledWith(expect.objectContaining({ limit: 5, minFollowers: 0 }));
    },
  );

  it('rejects invalid input and strips unrecognized properties', async () => {
    await request(app.getHttpServer()).post('/marketing/influencers').send({}).expect(400);
    await request(app.getHttpServer()).get('/marketing/influencers?limit=500').expect(400);
    await request(app.getHttpServer()).post('/marketing/influencers').send({
      name: 'Creator', country: 'eg', status: 'discovered', profiles: [], arbitrary: 'ignored',
    }).expect(201);
    expect(service.save).toHaveBeenCalledWith(expect.objectContaining({ name: 'Creator', country: 'EG' }));
    expect(service.save.mock.calls[0][0]).not.toHaveProperty('arbitrary');
  });

  it('returns 204 on deletion', async () => {
    await request(app.getHttpServer()).delete('/marketing/influencers/4').expect(204);
    expect(service.remove).toHaveBeenCalledWith(4);
  });
});
