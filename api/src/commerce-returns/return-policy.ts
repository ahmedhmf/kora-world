import {BadRequestException,ConflictException} from '@nestjs/common';
export const reasons=['defective','damaged','wrong_item','size','changed_mind','other'] as const;
export function object(raw:unknown,keys:string[]){if(!raw||typeof raw!=='object'||Array.isArray(raw)||Object.keys(raw).some(k=>!keys.includes(k)))throw new BadRequestException('Invalid return fields');return raw as Record<string,unknown>;}
export function integer(v:unknown,label:string,min=0,max=2147483647){if(typeof v!=='number'||!Number.isInteger(v)||v<min||v>max)throw new BadRequestException('Invalid '+label);return v;}
export function note(v:unknown,label:string,max=500,required=false){if(typeof v!=='string'||v.trim().length>max||(required&&!v.trim())||/[\u0000-\u0008\u000b-\u001f\u007f]/.test(v))throw new BadRequestException('Invalid '+label);return v.trim();}
export function uuid(v:unknown){if(typeof v!=='string'||!/^([a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12})$/i.test(v))throw new BadRequestException('Invalid return reference');return v.toLowerCase();}
export function requestInput(raw:unknown){
 const b=object(raw,['requestKey','kind','reason','note','locale','items']);
 if(!['return','exchange'].includes(b.kind as string)||!reasons.includes(b.reason as any)||!['en','ar'].includes(b.locale as string)||!Array.isArray(b.items)||!b.items.length||b.items.length>50)throw new BadRequestException('Invalid return request');
 const items=b.items.map(x=>{const i=object(x,['productId','quantity']);return {productId:integer(i.productId,'product',1),quantity:integer(i.quantity,'quantity',1,100000)};}).sort((a,b)=>a.productId-b.productId);
 if(new Set(items.map(i=>i.productId)).size!==items.length)throw new BadRequestException('Duplicate product');
 return {requestKey:uuid(b.requestKey),kind:b.kind as 'return'|'exchange',reason:b.reason as typeof reasons[number],note:note(b.note??'','customer note'),locale:b.locale as 'en'|'ar',items};
}
export function inspectionInput(raw:unknown){
 if(!Array.isArray(raw)||!raw.length||raw.length>50)throw new BadRequestException('Provide inspection for every requested line');
 const items=raw.map(x=>{const i=object(x,['productId','saleable','damaged','discarded']);return {productId:integer(i.productId,'product',1),saleable:integer(i.saleable,'saleable',0,100000),damaged:integer(i.damaged,'damaged',0,100000),discarded:integer(i.discarded,'discarded',0,100000)};});
 if(new Set(items.map(i=>i.productId)).size!==items.length)throw new BadRequestException('Duplicate inspection line');return items;
}
export function validateInspection(items:ReturnType<typeof inspectionInput>,lines:{product_id:number;quantity:number}[]){
 if(items.length!==lines.length||lines.some(l=>{const i=items.find(i=>i.productId===l.product_id);return !i||i.saleable+i.damaged+i.discarded!==l.quantity;}))throw new ConflictException('Inspected quantities must exactly match approved quantities');
}
// Allocate order discount deterministically by cumulative line totals, then allocate net line value
// by cumulative returned units. Integer BigInt preserves every piastre across multiple returns.
export function refundMerchandise(lines:{product_id:number;quantity:number;line_total_minor:number}[],discount:number,previous:Map<number,number>,selected:Map<number,number>){
 const sorted=[...lines].sort((a,b)=>a.product_id-b.product_id),subtotal=sorted.reduce((a,l)=>a+BigInt(l.line_total_minor),0n);
 if(subtotal<=0n||discount<0||BigInt(discount)>subtotal)throw new ConflictException('Invalid original price snapshot');
 let accum=0n,refund=0n;
 for(const l of sorted){
  const before=accum;accum+=BigInt(l.line_total_minor);
  const lineDiscount=BigInt(discount)*accum/subtotal-BigInt(discount)*before/subtotal;
  const net=BigInt(l.line_total_minor)-lineDiscount,past=previous.get(l.product_id)??0,qty=selected.get(l.product_id)??0;
  if(past<0||qty<0||past+qty>l.quantity)throw new ConflictException('Return quantity exceeds original order');
  refund+=net*BigInt(past+qty)/BigInt(l.quantity)-net*BigInt(past)/BigInt(l.quantity);
 }
 return Number(refund);
}
