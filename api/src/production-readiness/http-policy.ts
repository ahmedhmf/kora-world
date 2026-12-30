import {randomUUID} from 'node:crypto';
import type {Request,Response,NextFunction} from 'express';

export function exactOrigins(value:string|undefined,fallback:string[]):Set<string>{
 const values=value?.trim()?value.split(','):fallback;
 return new Set(values.map(s=>s.trim()).filter(s=>{
  try{const u=new URL(s);return (u.protocol==='https:'||u.protocol==='http:')&&u.origin===s;}catch{return false;}
 }));
}
export function staffOriginAllowed(origin:string|undefined,env:NodeJS.ProcessEnv):boolean{
 if(!origin)return true;
 if(env.NODE_ENV!=='production'||origin==='https://world.korafc.com')return true;
 return exactOrigins(env.CORS_ORIGINS,['https://world.korafc.com']).has(origin);
}
export function trustProxyHops(raw:string|undefined):number|false{
 // The default does not trust any client-supplied forwarding headers.
 if(!raw||raw==='0')return false;
 if(raw==='1')return 1;
 throw new Error('API_TRUST_PROXY_HOPS must be 0 or 1');
}
const publicRoute=/^\/storefront\/v1(?:\/|$)/i;
const routeClass=(path:string)=>{
 const m=/^\/storefront\/v1\/(products|checkout|account|support|merchandising)(?:\/|$)/i.exec(path);
 return m?m[1].toLowerCase():'other';
};
type Log=(record:Record<string,string|number>)=>void;
// Never log a URL, query string, body, client IP, cookie, identity or bearer credential.
// Only controlled categories and a generated correlation ID leave this middleware.
export function storefrontObservability(log:Log,slowMs=1000){
 return (req:Request,res:Response,next:NextFunction)=>{
  if(!publicRoute.test(req.path))return next();
  const id=randomUUID(),start=process.hrtime.bigint(),route=routeClass(req.path),method=['GET','HEAD','POST','OPTIONS'].includes(req.method)?req.method:'OTHER';
  res.setHeader('X-Request-ID',id);
  res.setHeader('Cache-Control','no-store');
  res.setHeader('Referrer-Policy','no-referrer');
  res.once('finish',()=>{
   const elapsedMs=Math.round(Number(process.hrtime.bigint()-start)/1e6);
   if(res.statusCode>=500||res.statusCode===429||elapsedMs>=slowMs)log({event:'storefront_http',requestId:id,route,method,status:res.statusCode,elapsedMs});
  });
  next();
 };
}

// Browser mutations from a disallowed origin must not reach staff cookie-protected routes.
// CLI/webhook requests without an Origin remain supported; public account/support enforce
// their own explicit storefront origin checks.
export function staffOriginGuard(req:Request,res:Response,next:NextFunction){
 if(!publicRoute.test(req.path)&&!['GET','HEAD','OPTIONS'].includes(req.method)&&
   !staffOriginAllowed(req.headers.origin,process.env)){
  res.status(403).json({statusCode:403,message:'Forbidden'});return;
 }
 next();
}
