import {exactOrigins} from '../production-readiness/http-policy';
import type { CorsOptions } from '@nestjs/common/interfaces/external/cors-options.interface';

export function storefrontCorsOptions(path:string,origin:string|undefined,env:NodeJS.ProcessEnv):CorsOptions|null{
  // Express routing is case-insensitive by default; apply the same policy to case variants.
  if(!/^\/storefront\/v1\/(?:products|checkout|account|support|merchandising)(?:\/|$)/i.test(path))return null;
  const origins=exactOrigins(env.COMMERCE_STOREFRONT_ORIGINS,['https://korafc.com','https://www.korafc.com']);
  if(env.NODE_ENV!=='production')for(const origin of ['http://localhost:4200','http://localhost:4300','http://localhost:3000','http://localhost:8080'])origins.add(origin);
  const account=/^\/storefront\/v1\/account(?:\/|$)/i.test(path);
  return {origin:typeof origin==='string'&&origins.has(origin),credentials:account,methods:account?['GET','HEAD','POST','OPTIONS']:/^\/storefront\/v1\/(?:checkout|support)(?:\/|$)/i.test(path)?['GET','HEAD','POST','OPTIONS']:['GET','HEAD','OPTIONS']};
}
