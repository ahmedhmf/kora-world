import {EventEmitter} from 'node:events';
import {exactOrigins,staffOriginAllowed,staffOriginGuard,storefrontObservability,trustProxyHops} from './http-policy';
import {HealthController} from './health.controller';
import {verifyJwt,signJwt} from '../auth/crypto-auth.helper';
import {createHmac} from 'node:crypto';
describe('production origin, proxy and diagnostic policy',()=>{
 it('permits exact origins only, including configured custom origins',()=>{
 const env={NODE_ENV:'production',CORS_ORIGINS:' https://world.korafc.com, https://staff.example.org '};
 for(const o of ['https://world.korafc.com','https://staff.example.org',undefined])expect(staffOriginAllowed(o,env)).toBe(true);
 for(const o of ['https://world.korafc.com.evil.example','https://world.korafc.com:443','null','https://evil.example'])expect(staffOriginAllowed(o,env)).toBe(false);
 expect([...exactOrigins('*,https://user:pass@example.org,http://example.org/path,https://example.org',[])]).toEqual(['https://example.org']);
 });
 it('never trusts forwarded headers by default and rejects ambiguous configuration',()=>{
 expect(trustProxyHops(undefined)).toBe(false);expect(trustProxyHops('0')).toBe(false);expect(trustProxyHops('1')).toBe(1);expect(()=>trustProxyHops('true')).toThrow();expect(()=>trustProxyHops('2')).toThrow();
 });
 it('rejects disallowed browser mutations while leaving public and origin-less server requests alone',()=>{
 const environment=process.env;process.env={...environment,NODE_ENV:'production',CORS_ORIGINS:'https://world.korafc.com'};
 try{const json=jest.fn(),res={status:jest.fn().mockReturnValue({json})},next=jest.fn();
 staffOriginGuard({path:'/auth/login',method:'POST',headers:{origin:'https://world.korafc.com.evil.example'}} as any,res as any,next);
 expect(res.status).toHaveBeenCalledWith(403);expect(next).not.toHaveBeenCalled();
 staffOriginGuard({path:'/storefront/v1/checkout/order',method:'POST',headers:{origin:'https://korafc.com'}} as any,res as any,next);
 staffOriginGuard({path:'/webhook',method:'POST',headers:{}} as any,res as any,next);expect(next).toHaveBeenCalledTimes(2);
 }finally{process.env=environment;}
 });
 it('logs only a generated ID, route class, method, status and elapsed time',()=>{
 const log=jest.fn(),next=jest.fn(),res=Object.assign(new EventEmitter(),{setHeader:jest.fn(),statusCode:503});
 storefrontObservability(log)({path:'/storefront/v1/account/orders/private-id',method:'GET',headers:{authorization:'Bearer secret'},url:'/storefront/v1/account/orders/private-id?email=private@example.invalid'} as any,res as any,next);
 res.emit('finish');expect(log).toHaveBeenCalledWith(expect.objectContaining({route:'account',method:'GET',status:503,event:'storefront_http'}));
 expect(JSON.stringify(log.mock.calls)).not.toMatch(/private|secret|email|Bearer/);
 expect(res.setHeader).toHaveBeenCalledWith('Cache-Control','no-store');expect(next).toHaveBeenCalled();
 });
 it('requires signed JWTs to contain a valid subject and current expiry',()=>{
 const secret='test-secret',header=Buffer.from('{"alg":"HS256","typ":"JWT"}').toString('base64url');
 const signed=(payload:object)=>{const body=Buffer.from(JSON.stringify(payload)).toString('base64url');return header+'.'+body+'.'+createHmac('sha256',secret).update(header+'.'+body).digest('base64url');};
 const current=Math.floor(Date.now()/1000);
 for(const p of [{sub:1},{sub:1,exp:current},{sub:1,exp:String(current+100)},{sub:0,exp:current+100}])expect(verifyJwt(signed(p),secret)).toBeNull();
 expect(verifyJwt(signJwt({sub:1,email:'test@invalid',name:'Test',role:'admin',supplierId:null},secret,60),secret)?.sub).toBe(1);
 });
});
describe('health probes',()=>{
 it('does not expose database failures and recovers after failure',async()=>{
 const query=jest.fn().mockRejectedValueOnce(Error('database private details')).mockResolvedValue([{ok:1}]);
 const health=new HealthController({query} as any);
 expect(health.live()).toEqual({status:'ok'});await expect(health.ready()).rejects.toThrow('Not ready');await expect(health.ready()).resolves.toEqual({status:'ok'});
 });
 it('coalesces overlapping readiness probes',async()=>{
 let resolve!:()=>void;const db={query:jest.fn().mockReturnValue(new Promise<void>(r=>resolve=r))};const health=new HealthController(db as any);
 const first=health.ready(),second=health.ready();resolve();await expect(first).resolves.toEqual({status:'ok'});await expect(second).resolves.toEqual({status:'ok'});expect(db.query).toHaveBeenCalledTimes(1);
 });
});
