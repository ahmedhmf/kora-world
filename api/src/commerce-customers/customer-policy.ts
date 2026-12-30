import {BadRequestException} from '@nestjs/common';
import {createHash,randomBytes,scrypt,timingSafeEqual} from 'node:crypto';
import {confirmationConfig} from '../storefront/order-confirmation-email';
export const tokenHash=(v:string)=>createHash('sha256').update(v).digest('hex');
export const newToken=()=>randomBytes(32).toString('base64url');
export const validToken=(v:unknown):v is string=>typeof v==='string'&&/^[A-Za-z0-9_-]{43}$/.test(v);
export function fields(raw:unknown,keys:string[]){if(!raw||typeof raw!=='object'||Array.isArray(raw)||Object.keys(raw).some(k=>!keys.includes(k)))throw new BadRequestException('Invalid account fields');return raw as Record<string,unknown>;}
export function value(v:unknown,max:number,required=true){if(typeof v!=='string'||v.trim().length>max||(required&&!v.trim())||/[\u0000-\u001f\u007f]/.test(v))throw new BadRequestException('Invalid account input');return v.trim();}
export function email(v:unknown){const s=value(v,254).toLowerCase();if(!/^[a-z0-9.!#$%&'*+/=?^_`{|}~-]+@[a-z0-9](?:[a-z0-9.-]*[a-z0-9])?\.[a-z]{2,63}$/.test(s)||s.split('@')[0].length>64)throw new BadRequestException('Invalid email');return s;}
export function password(v:unknown,strict=true){if(typeof v!=='string'||v.length>(128)||v.length<(strict?12:1)||Buffer.byteLength(v,'utf8')>512)throw new BadRequestException('Use a password of 12–128 characters');return v;}
export function locale(v:unknown){if(v!=='en'&&v!=='ar')throw new BadRequestException('Invalid language');return v;}
export function phone(v:unknown,required=true){const s=value(v,40,required).replace(/[\s()-]/g,'');if(!s&&!required)return null;const p=s.startsWith('01')?'+20'+s.slice(1):s.startsWith('0020')?'+'+s.slice(2):s;if(!/^\+201[0125]\d{8}$/.test(p))throw new BadRequestException('Use an Egyptian mobile number');return p;}
export function uuid(v:unknown){if(typeof v!=='string'||!/^([a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12})$/i.test(v))throw new BadRequestException('Invalid account reference');return v;}
export function revision(v:unknown){if(typeof v!=='number'||!Number.isInteger(v)||v<1||v>2147483647)throw new BadRequestException('Invalid revision');return v;}
export function page(v:unknown){if(v===undefined)return 0;if(typeof v!=='string'||!/^\d{1,6}$/.test(v))throw new BadRequestException('Invalid page');return Number(v);}
export function accountEnabled(env=process.env){return env.COMMERCE_CUSTOMER_ACCOUNTS_ENABLED==='true'&&env.COMMERCE_STOREFRONT_ENABLED==='true';}
export function accountMailConfig(env=process.env){return accountEnabled(env)?confirmationConfig({...env,COMMERCE_ORDER_EMAIL_ENABLED:'true'}):null;}
// Independent async password hashing; no ERP password or JWT reuse.
const options={N:65536,r:8,p:1,maxmem:128*1024*1024};
function key(p:string,salt:Buffer):Promise<Buffer>{return new Promise((resolve,reject)=>scrypt(p,salt,64,options,(err,d)=>err?reject(err):resolve(d)));}
export async function hashPassword(p:string){const salt=randomBytes(16),d=await key(p,salt);return 'scrypt-v1:'+salt.toString('hex')+':'+d.toString('hex');}
export async function verifyPassword(p:string,stored:string|undefined){
 const parts=stored?.split(':')??[],valid=parts[0]==='scrypt-v1'&&/^[a-f0-9]{32}$/.test(parts[1]??'')&&/^[a-f0-9]{128}$/.test(parts[2]??'');
 const salt=valid?Buffer.from(parts[1],'hex'):Buffer.alloc(16),expected=valid?Buffer.from(parts[2],'hex'):Buffer.alloc(64);
 const d=await key(p,salt);return timingSafeEqual(d,expected)&&valid;
}
