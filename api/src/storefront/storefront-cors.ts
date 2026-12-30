import type { CorsOptions } from '@nestjs/common/interfaces/external/cors-options.interface';

export function storefrontCorsOptions(path:string,origin:string|undefined,env:NodeJS.ProcessEnv):CorsOptions|null{
  // Express routing is case-insensitive by default; apply the same policy to case variants.
  if(!/^\/storefront\/v1\/(?:products|checkout|account|support|merchandising)(?:\/|$)/i.test(path))return null;
  const origins=(env.COMMERCE_STOREFRONT_ORIGINS??'https://korafc.com,https://www.korafc.com')
    .split(',').map(o=>o.trim()).filter(o=>o&&o!=='*');
  if(env.NODE_ENV!=='production')origins.push('http://localhost:4200','http://localhost:3000','http://localhost:8080');
  const account=/^\/storefront\/v1\/account(?:\/|$)/i.test(path);
  return {origin:typeof origin==='string'&&origins.includes(origin),credentials:account,methods:account?['GET','HEAD','POST','OPTIONS']:/^\/storefront\/v1\/(?:checkout|support)(?:\/|$)/i.test(path)?['GET','HEAD','POST','OPTIONS']:['GET','HEAD','OPTIONS']};
}
