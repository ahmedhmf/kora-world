import { BadRequestException } from '@nestjs/common';

export type Granularity = 'day'|'week'|'month'|'year';
export interface AnalyticsFilters { from:string; to:string; granularity:Granularity; payment:string; governorate:string; lowStock:number; days:number; }
const DAY=86400000;
export function cairoDate(d:Date){
  const parts=new Intl.DateTimeFormat('en-CA',{timeZone:'Africa/Cairo',year:'numeric',month:'2-digit',day:'2-digit'}).formatToParts(d);
  return ['year','month','day'].map(k=>parts.find(p=>p.type===k)!.value).join('-');
}
function validDate(v:unknown):v is string {
  if(typeof v!=='string'||!/^20\d\d-\d\d-\d\d$/.test(v))return false;
  const d=new Date(v+'T00:00:00Z');return Number.isFinite(d.getTime())&&d.toISOString().slice(0,10)===v;
}
export function parseAnalyticsFilters(raw:Record<string,unknown>,now=new Date()):AnalyticsFilters {
  const today=cairoDate(now), defaultFrom=new Date(Date.parse(today+'T00:00:00Z')-29*DAY).toISOString().slice(0,10);
  const {from=defaultFrom,to=today,granularity='day',payment='',governorate='',lowStock='5'}=raw;
  if(Object.keys(raw).some(k=>!['from','to','granularity','payment','governorate','lowStock'].includes(k))||!validDate(from)||!validDate(to)||
    !['day','week','month','year'].includes(granularity as string)||!['','cod','prepaid'].includes(payment as string)||typeof governorate!=='string'||governorate.length>100||typeof lowStock!=='string'||!/^\d{1,3}$/.test(lowStock)||Number(lowStock)>100)throw new BadRequestException('Invalid analytics filters');
  const days=(Date.parse(to)-Date.parse(from))/DAY+1;
  if(days<1||days>1096||to>today)throw new BadRequestException('Choose a date range of up to 3 years ending today or earlier');
  return {from,to,granularity:granularity as Granularity,payment:payment as string,governorate:governorate.trim(),lowStock:Number(lowStock),days};
}
export function period(date:string,granularity:Granularity){
  if(granularity==='year')return date.slice(0,4)+'-01-01';
  if(granularity==='month')return date.slice(0,7)+'-01';
  if(granularity==='week'){const d=new Date(date+'T00:00:00Z');d.setUTCDate(d.getUTCDate()-(d.getUTCDay()+6)%7);return d.toISOString().slice(0,10);}
  return date;
}
export function periods(f:AnalyticsFilters){const keys=new Set<string>();for(let t=Date.parse(f.from);t<=Date.parse(f.to);t+=DAY)keys.add(period(new Date(t).toISOString().slice(0,10),f.granularity));return [...keys];}
export function moneyInput(v:unknown,label:string):number|null {
  if(v===null)return null;if(typeof v!=='number'||!Number.isInteger(v)||v<0||v>2147483647)throw new BadRequestException('Invalid '+label);return v;
}
export function parseCostInput(raw:unknown){
  if(!raw||typeof raw!=='object'||Array.isArray(raw))throw new BadRequestException('Invalid cost settings');
  const b=raw as Record<string,unknown>;
  if(typeof b.revision!=='number'||!Number.isInteger(b.revision)||b.revision<1)throw new BadRequestException('Invalid cost revision');
  if(b.kind==='defaults'&&Object.keys(b).every(k=>['kind','revision','packagingMinor','shippingMinor'].includes(k)))return {kind:'defaults' as const,revision:b.revision,packagingMinor:moneyInput(b.packagingMinor,'packaging cost'),shippingMinor:moneyInput(b.shippingMinor,'shipping cost')};
  if(b.kind==='sku'&&Object.keys(b).every(k=>['kind','revision','productId','amountMinor','sourceNote'].includes(k))&&typeof b.productId==='number'&&Number.isInteger(b.productId)&&b.productId>0&&b.productId<=2147483647&&typeof b.sourceNote==='string'&&b.sourceNote.trim().length<=240){
    const amountMinor=moneyInput(b.amountMinor,'landed unit cost');if(amountMinor!==null&&!b.sourceNote.trim())throw new BadRequestException('Provide a cost source note');
    return {kind:'sku' as const,revision:b.revision,productId:b.productId,amountMinor,sourceNote:b.sourceNote.trim()};
  }
  throw new BadRequestException('Invalid cost settings');
}
