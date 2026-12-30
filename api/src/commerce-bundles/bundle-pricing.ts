import {EntityManager} from 'typeorm';
import {resolvePromotion,publicPromotion,ShippingRate,PromoLine} from '../commerce-promotions/promotion-pricing';
export const bundlesEnabled=(env=process.env)=>env.COMMERCE_BUNDLES_ENABLED==='true'&&env.COMMERCE_STOREFRONT_ENABLED==='true';
export type BundleComponent={productId:number;slug:string;quantity:number;listingId:number};
export type BundleTerm={id:number;revision:number;nameEn:string;nameAr:string;descriptionEn:string;descriptionAr:string;kind:'fixed_price'|'percent';value:number;components:BundleComponent[]};
export type BundleLine=PromoLine&{quantity:number;unitPriceMinor:number};
export type AppliedBundle={term:BundleTerm;key:string;sets:number;retailMinor:number;discountMinor:number;components:{productId:number;slug:string;quantity:number;unitPriceMinor:number}[];shipping:ShippingRate};
export function bundleDiscount(kind:BundleTerm['kind'],value:number,retail:number){
 const discount=kind==='fixed_price'?retail-value:Math.floor(retail*value/10000);
 return Math.max(0,Math.min(retail-1,discount));
}
export function matchBundle(term:BundleTerm,lines:BundleLine[]){
 if(!term.components.length)return null;
 const matches=term.components.map(c=>({c,l:lines.find(l=>l.productId===c.productId&&l.slug===c.slug)}));
 if(matches.some(x=>!x.l))return null;
 const sets=Math.min(...matches.map(({c,l})=>Math.floor(l!.quantity/c.quantity)));
 if(sets<1)return null;
 const retail=matches.reduce((n,{c,l})=>n+c.quantity*l!.unitPriceMinor,0);
 const perSet=bundleDiscount(term.kind,term.value,retail);
 if(!perSet)return null;
 return {sets,retailMinor:retail*sets,discountMinor:perSet*sets,components:matches.map(({c,l})=>({productId:c.productId,slug:c.slug,quantity:c.quantity,unitPriceMinor:l!.unitPriceMinor}))};
}
export async function activeBundles(m:EntityManager):Promise<BundleTerm[]>{
 return m.query(`SELECT b.id,b.revision,b.name_en AS "nameEn",b.name_ar AS "nameAr",b.description_en AS "descriptionEn",b.description_ar AS "descriptionAr",b.kind,b.value,
 jsonb_agg(jsonb_build_object('productId',c.product_id,'slug',l.slug,'quantity',c.quantity,'listingId',c.listing_id) ORDER BY c.product_id) AS components
 FROM commerce_bundles b JOIN commerce_bundle_components c ON c.bundle_id=b.id JOIN store_listings l ON l.id=c.listing_id WHERE b.enabled
 GROUP BY b.id HAVING bool_and(l.state='published' AND l.slug IS NOT NULL AND l.market_code='EG') ORDER BY b.id LIMIT 200`);
}
// Existing promotion lock serializes all offer edits and checkout before inventory locks.
// A bundle competes with the existing automatic offer, not with explicit referral/coupon codes.
export async function resolveCheckoutOffer(m:EntityManager,code:string|undefined,lines:BundleLine[],subtotal:number,phone:string|undefined,shipping:(net:number)=>Promise<ShippingRate>){
 const promo=await resolvePromotion(m,code,lines,subtotal,phone,shipping);
 let bundle:AppliedBundle|null=null,best=subtotal-(promo.applied?.discountMinor??0)+promo.shipping.shippingMinor;
 if(!code&&bundlesEnabled()){
  const terms=await activeBundles(m);
  for(const term of terms){
   const match=matchBundle(term,lines);if(!match)continue;
   const rate=await shipping(subtotal-match.discountMinor),total=subtotal-match.discountMinor+rate.shippingMinor;
   if(total<best){best=total;bundle={term,key:'b:'+term.id+':'+term.revision+':'+match.sets,...match,shipping:rate};}
  }
 }
 return {applied:bundle?null:promo.applied,bundle,shipping:bundle?.shipping??promo.shipping};
}
export function publicCheckoutOffer(offer:Awaited<ReturnType<typeof resolveCheckoutOffer>>){
 const b=offer.bundle;
 return b?{key:b.key,code:null,shippingDiscountMinor:0,bundle:{id:b.term.id,nameEn:b.term.nameEn,nameAr:b.term.nameAr,sets:b.sets,discountMinor:b.discountMinor}}:publicPromotion(offer.applied);
}
export async function recordBundle(m:EntityManager,orderId:number,b:AppliedBundle|null){
 if(b)await m.query('INSERT INTO commerce_bundle_redemptions(order_id,bundle_id,revision,name_en,name_ar,sets,retail_minor,discount_minor,components) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9::jsonb)',[orderId,b.term.id,b.term.revision,b.term.nameEn,b.term.nameAr,b.sets,b.retailMinor,b.discountMinor,JSON.stringify(b.components)]);
}
