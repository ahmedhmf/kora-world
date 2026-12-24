import {BadRequestException} from '@nestjs/common';
export type ShippingMode='internal'|'external_manual';
export interface ShippingProviderProfile {code:string;name:string;mode:ShippingMode;active:boolean;revision:number}
export function fields(raw:unknown,keys:string[]){
 if(!raw||typeof raw!=='object'||Array.isArray(raw)||Object.keys(raw).some(k=>!keys.includes(k)))throw new BadRequestException('Invalid shipping fields');
 return raw as Record<string,unknown>;
}
export function shippingText(value:unknown,label:string,max:number){
 if(typeof value!=='string'||!value.trim()||value.trim().length>max||/[\u0000-\u001f\u007f]/.test(value))throw new BadRequestException('Invalid '+label);
 return value.trim();
}
export function shippingCode(value:unknown){
 const code=shippingText(value,'provider code',40);
 if(!/^[a-z0-9]+(-[a-z0-9]+)*$/.test(code))throw new BadRequestException('Use a lowercase provider code with hyphens');
 return code;
}
export function shippingInteger(value:unknown,label:string,min=0){
 if(typeof value!=='number'||!Number.isInteger(value)||value<min||value>2147483647)throw new BadRequestException('Invalid '+label);
 return value;
}
export function shippingDate(value:unknown,now=new Date()):string|null{
 if(value===null||value===undefined||value==='')return null;
 if(typeof value!=='string'||!/^\d{4}-\d{2}-\d{2}$/.test(value))throw new BadRequestException('Invalid date');
 const date=new Date(value+'T00:00:00Z');
 if(!Number.isFinite(date.getTime())||date.toISOString().slice(0,10)!==value)throw new BadRequestException('Invalid date');
 const today=new Intl.DateTimeFormat('sv-SE',{timeZone:'Africa/Cairo',year:'numeric',month:'2-digit',day:'2-digit'}).format(now);
 const limit=new Date(today+'T00:00:00Z');limit.setUTCDate(limit.getUTCDate()+90);
 if(value<today||value>limit.toISOString().slice(0,10))throw new BadRequestException('Choose a date within the next 90 days');
 return value;
}
export interface BookingDetails {trackingNumber:string;bookingReference:string|null}
// The adapter contract deliberately does not pretend to call a courier API.
// Future network adapters must implement durable claims, verified callbacks and uncertain-result handling.
export interface ShippingProviderAdapter {prepare(orderId:number,bookingId:string,raw:Record<string,unknown>):BookingDetails}
export class InternalDeliveryAdapter implements ShippingProviderAdapter {
 prepare(orderId:number,bookingId:string,raw:Record<string,unknown>){
  if(raw.trackingNumber||raw.bookingReference)throw new BadRequestException('Internal delivery generates its own tracking number');
  return {trackingNumber:'KORA-D-'+orderId+'-'+bookingId.slice(0,8).toUpperCase(),bookingReference:null};
 }
}
export class ExternalManualAdapter implements ShippingProviderAdapter {
 prepare(_orderId:number,_bookingId:string,raw:Record<string,unknown>){
  if(raw.verified!==true)throw new BadRequestException('Confirm the booking exists in the courier portal');
  return {trackingNumber:shippingText(raw.trackingNumber,'tracking number',120),bookingReference:shippingText(raw.bookingReference,'booking reference',160)};
 }
}
export function shippingAdapter(mode:ShippingMode):ShippingProviderAdapter{
 if(mode==='internal')return new InternalDeliveryAdapter();
 if(mode==='external_manual')return new ExternalManualAdapter();
 throw new BadRequestException('Unsupported shipping provider mode');
}
