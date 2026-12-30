import { NestFactory } from '@nestjs/core';
import { AppModule } from './app.module';
import { Logger, ValidationPipe } from '@nestjs/common';
import helmet from 'helmet';
import cookieParser from 'cookie-parser';
import type { Request } from 'express';
import type { CorsOptionsCallback } from '@nestjs/common/interfaces/external/cors-options.interface';
import { storefrontCorsOptions } from './storefront/storefront-cors';
import {staffOriginAllowed,staffOriginGuard,storefrontObservability,trustProxyHops} from './production-readiness/http-policy';

async function bootstrap() {
  const app = await NestFactory.create(AppModule);

  app.getHttpAdapter().getInstance().set('trust proxy',trustProxyHops(process.env.API_TRUST_PROXY_HOPS));
  const logger=new Logger('StorefrontHTTP');
  app.use(storefrontObservability(record=>logger.warn(JSON.stringify(record))));
  // Use Helmet to secure HTTP headers
  // crossOriginResourcePolicy must be 'cross-origin' so the Angular frontend
  // (on a different port/origin) can load images served by the API.
  app.use(
    helmet({
      crossOriginResourcePolicy: { policy: 'cross-origin' },
      contentSecurityPolicy: false, // managed by the Angular app / nginx
    }),
  );

  // Use Cookie Parser for reading HttpOnly JWT cookies
  app.use(cookieParser());
  app.use(staffOriginGuard);

  app.useGlobalPipes(new ValidationPipe({ whitelist: true, transform: true }));

  // Configure CORS to restrict allowed origins based on environment
  // Public storefront requests have a separate, credential-free CORS policy.
  // Never add storefront origins to the authenticated ERP allowlist simply to read the catalog.
  app.enableCors((req:Request,done:CorsOptionsCallback)=>{
    const publicOptions=storefrontCorsOptions(req.path,req.headers.origin,process.env);
    if(publicOptions)return done(null,publicOptions);
    return done(null,{
      origin:staffOriginAllowed(req.headers.origin,process.env),
      credentials:true,
    });
  });

  await app.listen(process.env.PORT ?? 3000);
}
void bootstrap();
