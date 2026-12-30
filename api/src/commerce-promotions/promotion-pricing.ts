import {BadRequestException,ConflictException} from '@nestjs/common';
import {EntityManager} from 'typeorm';
import {normalizeAffiliateCode,rateAmount} from '../marketing/affiliates/affiliate-pricing';
export const promotionsEnabled=()=>process.env.COMMERCE_PROMOTIONS_ENABLED==='true';
export const promotionLock=(m:EntityManager)=>m.query("SELECT pg_advisory_xact_lock(hashtextextended('commerce-promotion-policy',0))");
export type PromoLine={productId:number;slug:string;category:string|null;lineTotalMinor:number};
export type Promotion={id:number;name:string;code:string|null;kind:'percent'|'fixed'|'free_shipping';value:number;min_subtotal_minor:number;max_discount_minor:number|null;scope:'all'|'category'|'listing'|'sku';category:string|null;listing_slug:string|null;sku_ids:number[];max_uses:number|null;per_phone:number|null;revision:number;campaign_id:number|null};
export type ShippingRate={shippingMinor:number;governorate:string;rateId?:number;revision?:number};
export type AppliedPromotion={promotion:Promotion;key:string;discountMinor:number;shippingDiscountMinor:number;shipping:ShippingRate};
export function promotionCode(input:unknown){return normalizeAffiliateCode(input);}
export function promotionKey(value:unknown){
  if(value===null)return null;
  if(typeof value!=='string'||! /^(?:\d{1,10}:\d{1,10}|b:\d{1,10}:\d{1,10}:(?:[1-9]|1\d|20))$/.test(value))throw new BadRequestException('Invalid promotion quote');
  return value;
}
export function discountFor(p:Promotion,lines:PromoLine[],subtotal:number):number|null{
  const eligible=lines.filter(l=>p.scope==='all'||(p.scope==='category'&&l.category===p.category)||(p.scope==='listing'&&l.slug===p.listing_slug)||(p.scope==='sku'&&p.sku_ids.includes(l.productId))).reduce((sum,l)=>sum+l.lineTotalMinor,0);
  if(!eligible||subtotal<p.min_subtotal_minor)return null;
  if(p.kind==='free_shipping')return 0;
  const amount=p.kind==='percent'?rateAmount(eligible,p.value):p.value;
  const discount=Math.min(amount,p.max_discount_minor??amount,eligible,subtotal-1);
  return discount>0?discount:null;
}
// Order creation holds the global promotion lock before inventory locks. The phone
// is deliberately checked only on final creation, not anonymously via quotes.
export async function resolvePromotion(m:EntityManager,code:string|undefined,lines:PromoLine[],subtotal:number,phone:string|undefined,shipping:(net:number)=>Promise<ShippingRate>){
  const base=await shipping(subtotal);
  if(!promotionsEnabled()){
    if(code)throw new ConflictException('Promotion unavailable; remove code');
    return {applied:null,shipping:base};
  }
  const candidates:Promotion[]=await m.query(`SELECT p.* FROM commerce_promotions p
    WHERE p.enabled AND p.starts_at<=statement_timestamp() AND p.ends_at>statement_timestamp()
      AND (($1::text IS NULL AND p.code IS NULL) OR p.code=$1)
      AND (p.max_uses IS NULL OR (SELECT count(*) FROM commerce_promotion_redemptions r WHERE r.promotion_id=p.id)<p.max_uses)
    ORDER BY p.id`,[code??null]);
  let best:AppliedPromotion|null=null,bestTotal=subtotal+base.shippingMinor;
  for(const p of candidates){
    const discount=discountFor(p,lines,subtotal);
    if(discount===null)continue;
    if(phone&&p.per_phone!==null){
      const [r]=await m.query(`SELECT count(*)::int AS used FROM commerce_promotion_redemptions r JOIN commerce_orders o ON o.id=r.order_id WHERE r.promotion_id=$1 AND o.customer_phone=$2`,[p.id,phone]);
      if(r.used>=p.per_phone)continue;
    }
    const quoted=discount?await shipping(subtotal-discount):base;
    const waiver=p.kind==='free_shipping'?quoted.shippingMinor:0;
    const rate={...quoted,shippingMinor:quoted.shippingMinor-waiver};
    const total=subtotal-discount+rate.shippingMinor;
    if(total<bestTotal){best={promotion:p,key:p.id+':'+p.revision,discountMinor:discount,shippingDiscountMinor:waiver,shipping:rate};bestTotal=total;}
  }
  if(code&&!best)throw new ConflictException('Promotion unavailable or not eligible; remove code or review your quote');
  return {applied:best,shipping:best?.shipping??base};
}
export function publicPromotion(p:AppliedPromotion|null){return p?{key:p.key,code:p.promotion.code,shippingDiscountMinor:p.shippingDiscountMinor}:null;}
export async function recordPromotion(m:EntityManager,orderId:number,p:AppliedPromotion|null){
 if(p)await m.query(`INSERT INTO commerce_promotion_redemptions(order_id,promotion_id,revision,code,name,campaign_id,discount_minor,shipping_discount_minor) VALUES($1,$2,$3,$4,$5,$6,$7,$8)`,
 [orderId,p.promotion.id,p.promotion.revision,p.promotion.code,p.promotion.name,p.promotion.campaign_id,p.discountMinor,p.shippingDiscountMinor]);
}
