import {BadRequestException} from '@nestjs/common';
import {confirmationConfig} from '../storefront/order-confirmation-email';
import {fields,value,locale,email,phone,uuid} from '../commerce-customers/customer-policy';
export const categories=['general','order','shipping','return','warranty','product'] as const;
export const statuses=['open','in_progress','waiting_customer','resolved','closed'] as const;
export const priorities=['low','normal','high','urgent'] as const;
export function choice<T extends string>(v:unknown,choices:readonly T[]):T{if(typeof v!=='string'||!choices.includes(v as T))throw new BadRequestException('Invalid support option');return v as T;}
export function message(v:unknown){if(typeof v!=='string'||!v.trim()||v.trim().length>4000||/[\u0000-\u0008\u000b-\u001f\u007f]/.test(v))throw new BadRequestException('Enter a message up to 4000 characters');return v.trim();}
export function numeric(v:unknown){if(typeof v!=='number'||!Number.isSafeInteger(v)||v<1||v>2147483647)throw new BadRequestException('Invalid reference');return v;}
export function supportEnabled(env=process.env){return env.COMMERCE_SUPPORT_ENABLED==='true'&&env.COMMERCE_STOREFRONT_ENABLED==='true';}
export function supportMail(env=process.env){return supportEnabled(env)?confirmationConfig({...env,COMMERCE_ORDER_EMAIL_ENABLED:'true'}):null;}
export function createInput(raw:unknown,account:boolean){const b=fields(raw,account?['requestKey','locale','category','subject','message','orderId','returnId']:['requestKey','locale','category','subject','message','name','email','phone','orderToken','turnstileToken','returnId']);
 return {requestKey:uuid(b.requestKey),locale:locale(b.locale),category:choice(b.category,categories),subject:value(b.subject,160),message:message(b.message),
 orderId:b.orderId==null?null:numeric(b.orderId),returnId:b.returnId==null?null:uuid(b.returnId),
 name:account?null:value(b.name,160),email:account?null:email(b.email),phone:account?null:phone(b.phone??'',false),orderToken:b.orderToken,turnstileToken:b.turnstileToken};}
export const reference=(n:string|number)=>'KS-'+String(n).padStart(6,'0');
