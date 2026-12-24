import {promotionCode,promotionKey} from '../commerce-promotions/promotion-pricing';
import { BadRequestException, NotFoundException } from '@nestjs/common';
import { normalizeAffiliateCode } from '../marketing/affiliates/affiliate-pricing';
const MAX=2147483647;
export const MAX_GUEST_ORDER_ITEMS=20;
function object(value:unknown,keys:string[]){
  if(!value||typeof value!=='object'||Array.isArray(value)||Object.keys(value).some(k=>!keys.includes(k)))throw new BadRequestException('Invalid checkout fields');
  return value as Record<string,unknown>;
}
function text(value:unknown,label:string,max:number,min=1){
  if(typeof value!=='string'||value.trim().length<min||value.trim().length>max||/[\u0000-\u001f\u007f]/.test(value))throw new BadRequestException('Invalid '+label);
  return value.trim();
}
function integer(value:unknown,label:string,min=1,max=MAX){
  if(typeof value!=='number'||!Number.isInteger(value)||value<min||value>max)throw new BadRequestException('Invalid '+label);
  return value;
}
export function normalizePhone(value:unknown){
  const n=text(value,'Egyptian mobile number',40).replace(/[ ()-]/g,'');
  const local=n.startsWith('+20')?'0'+n.slice(3):n.startsWith('0020')?'0'+n.slice(4):n;
  if(!/^01[0-9]{9}$/.test(local))throw new BadRequestException('Enter an Egyptian mobile number');
  return '+20'+local.slice(1);
}
export type CartLine={slug:string;productId:number;quantity:number};
export function cart(value:unknown,priced=false){
  if(!Array.isArray(value)||value.length<1||value.length>10)throw new BadRequestException('Choose 1–10 distinct variants');
  const lines=value.map(raw=>{
    const v=object(raw,priced?['slug','productId','quantity','expectedUnitPriceMinor']:['slug','productId','quantity']);
    const slug=text(v.slug,'product slug',120);
    if(!/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(slug))throw new BadRequestException('Invalid product slug');
    return {slug,productId:integer(v.productId,'product'),quantity:integer(v.quantity,'quantity',1,MAX_GUEST_ORDER_ITEMS),
      ...(priced?{expectedUnitPriceMinor:integer(v.expectedUnitPriceMinor,'expected retail price')}: {})};
  }).sort((a,b)=>a.productId-b.productId);
  if(new Set(lines.map(l=>l.productId)).size!==lines.length||lines.reduce((sum,l)=>sum+l.quantity,0)>MAX_GUEST_ORDER_ITEMS)throw new BadRequestException('Choose distinct variants and at most 20 total items');
  return lines;
}
export function quoteInput(raw:unknown){
  const b=object(raw,['items','governorate','locale','affiliateCode','promotionMode','promotionCode']);
  const locale=b.locale??'en';
  if(locale!=='en'&&locale!=='ar')throw new BadRequestException('Invalid locale');
  const affiliateCode=normalizeAffiliateCode(b.affiliateCode), promo=promotionCode(b.promotionCode);
  if((b.promotionMode!==undefined&&b.promotionMode!==true)||(promo&&!b.promotionMode)||(affiliateCode&&b.promotionMode))throw new BadRequestException('Choose only one discount source');
  return {items:cart(b.items),governorate:text(b.governorate,'governorate',100),locale:locale as 'en'|'ar',affiliateCode,...(b.promotionMode?{promotionMode:true as const,promotionCode:promo}:{})};
}
export function orderInput(raw:unknown){
  const b=object(raw,['items','governorate','locale','customerName','customerEmail','customerPhone','shippingAddress','shippingCity','paymentMethod','expectedShippingMinor','expectedDiscountMinor','affiliateCode','promotionMode','promotionCode','expectedPromotionKey','cartReminderToken']);
  const locale=b.locale??'en';
  if(locale!=='en'&&locale!=='ar')throw new BadRequestException('Invalid locale');
  if(b.paymentMethod!=='cod'&&b.paymentMethod!=='prepaid')throw new BadRequestException('Invalid payment method');
  const affiliateCode=normalizeAffiliateCode(b.affiliateCode);
  const promo=promotionCode(b.promotionCode),mode=b.promotionMode===true;
  if((b.promotionMode!==undefined&&!mode)||(promo&&!mode)||(affiliateCode&&mode)||(!mode&&b.expectedPromotionKey!==undefined))throw new BadRequestException('Choose only one discount source');
  const reminderToken=b.cartReminderToken;
  if(reminderToken!==undefined&&(typeof reminderToken!=='string'||!/^[A-Za-z0-9_-]{43}$/.test(reminderToken)))throw new BadRequestException('Invalid cart reminder credential');
  const expectedPromotionKey=mode?promotionKey(b.expectedPromotionKey):undefined;
  const expectedDiscountMinor=affiliateCode||mode?integer(b.expectedDiscountMinor,'discount quote',0):b.expectedDiscountMinor===undefined?undefined:integer(b.expectedDiscountMinor,'discount quote',0,0);
  const email=b.customerEmail===undefined||b.customerEmail===null||b.customerEmail===''?undefined:text(b.customerEmail,'email',254);
  if(email&&!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email))throw new BadRequestException('Invalid email');
  if(b.paymentMethod==='prepaid'&&!email)throw new BadRequestException('Email is required for prepaid orders');
  return {items:cart(b.items,true).map(l=>({...l,expectedUnitPriceMinor:l.expectedUnitPriceMinor!})),governorate:text(b.governorate,'governorate',100),
    locale:locale as 'en'|'ar',paymentMethod:b.paymentMethod as 'cod'|'prepaid',customerName:text(b.customerName,'customer name',160,2),customerEmail:email,customerPhone:normalizePhone(b.customerPhone),
    shippingAddress:text(b.shippingAddress,'delivery address',500,8),shippingCity:text(b.shippingCity,'city',100,2),expectedShippingMinor:integer(b.expectedShippingMinor,'shipping quote',0),
    ...(typeof reminderToken==='string'?{cartReminderToken:reminderToken}:{}),...(affiliateCode?{affiliateCode,expectedDiscountMinor}:{}),...(mode?{promotionMode:true as const,promotionCode:promo,expectedPromotionKey,expectedDiscountMinor}:{})};
}
export function challengeInput(raw:unknown){return text(object(raw,['turnstileToken']).turnstileToken,'challenge token',2048);}
export function bearerToken(value:unknown){
  if(typeof value!=='string'||!/^Bearer [A-Za-z0-9_-]{43}$/.test(value))throw new NotFoundException('Checkout not found');
  return value.slice(7);
}

