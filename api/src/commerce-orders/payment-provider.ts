import { BadRequestException, ServiceUnavailableException, UnauthorizedException } from '@nestjs/common';
import { createHash, createHmac, timingSafeEqual } from 'node:crypto';

export interface PaymentRequest {
  orderId:number; amountMinor:number; expiresIn:number; customerName:string; customerEmail:string;
  customerPhone:string; address:string; city:string; governorate:string;
}
export interface VerifiedPaymentEvent {
  provider:'paymob'; providerOrderId:string; reference:string; amountMinor:number; currency:string;
  outcome:'captured'|'declined'|'review'; signatureHash:string;
}
export interface PaymentProvider {
  assertReady():void;
  createCheckout(input:PaymentRequest):Promise<{providerOrderId:string;checkoutUrl:string}>;
  verify(body:unknown,signature:unknown):VerifiedPaymentEvent;
}
const fields=['amount_cents','created_at','currency','error_occured','has_parent_transaction','id','integration_id','is_3d_secure','is_auth','is_capture','is_refunded','is_standalone_payment','is_voided','order.id','owner','pending','source_data.pan','source_data.sub_type','source_data.type','success'];
function field(obj:Record<string,unknown>,path:string):unknown {
  let value:unknown=obj;
  for(const key of path.split('.')){
    if(!value||typeof value!=='object'||!Object.prototype.hasOwnProperty.call(value,key))throw new BadRequestException('Incomplete payment callback');
    value=(value as Record<string,unknown>)[key];
  }
  if(value!==null&&!['boolean','number','string'].includes(typeof value))throw new BadRequestException('Invalid payment callback field');
  return value;
}
export class PaymobPaymentProvider implements PaymentProvider {
  constructor(private readonly env:NodeJS.ProcessEnv=process.env){}
  private config(){
    const secret=this.env.PAYMOB_SECRET_KEY,publicKey=this.env.PAYMOB_PUBLIC_KEY,hmac=this.env.PAYMOB_HMAC_SECRET;
    const integration=Number(this.env.PAYMOB_INTEGRATION_ID);
    const callback=this.env.PAYMOB_NOTIFICATION_URL,redirect=this.env.PAYMOB_REDIRECTION_URL;
    // Initial adapter is explicitly test-only. Never accept live credentials.
    if(this.env.NODE_ENV==='production'||this.env.COMMERCE_PAYMOB_TEST_ENABLED!=='true'||!secret||! /^(egy_)?sk_test_/.test(secret)||!publicKey||! /^(egy_)?pk_test_/.test(publicKey)||!hmac||
      !Number.isSafeInteger(integration)||integration<=0||!callback?.startsWith('https://')||!redirect?.startsWith('https://'))throw new ServiceUnavailableException('Paymob test checkout is disabled or not configured');
    return {secret,publicKey,hmac,integration,callback,redirect};
  }
  assertReady(){this.config();}
  async createCheckout(input:PaymentRequest){
    const c=this.config(),[first,...last]=input.customerName.trim().split(/\s+/);
    const res=await fetch('https://accept.paymob.com/v1/intention/',{method:'POST',headers:{Authorization:'Token '+c.secret,'Content-Type':'application/json'},
      redirect:'error',signal:AbortSignal.timeout(10000),body:JSON.stringify({amount:input.amountMinor,currency:'EGP',payment_methods:[c.integration],
        items:[{name:'KORA order '+input.orderId,amount:input.amountMinor,quantity:1,description:'Order including delivery'}],
        billing_data:{first_name:first,last_name:last.join(' ')||first,phone_number:input.customerPhone,email:input.customerEmail,street:input.address,
          city:input.city,state:input.governorate,country:'EG',building:'NA',floor:'NA',apartment:'NA'},
        expiration:input.expiresIn,special_reference:'KORA-WORLD-'+input.orderId,notification_url:c.callback,redirection_url:c.redirect})});
    if(!res.ok)throw new ServiceUnavailableException('Payment provider did not confirm checkout creation');
    const data=await res.json() as {intention_order_id?:unknown;client_secret?:unknown};
    if(typeof data.intention_order_id!=='number'||!Number.isSafeInteger(data.intention_order_id)||data.intention_order_id<=0||typeof data.client_secret!=='string'||!data.client_secret)throw new ServiceUnavailableException('Unexpected payment provider response');
    const checkout=new URL('https://accept.paymob.com/unifiedcheckout/');
    checkout.searchParams.set('publicKey',c.publicKey);checkout.searchParams.set('clientSecret',data.client_secret);
    return {providerOrderId:String(data.intention_order_id),checkoutUrl:checkout.toString()};
  }
  verify(body:unknown,signature:unknown):VerifiedPaymentEvent{
    const c=this.config();
    if(typeof signature!=='string'||!/^[a-fA-F0-9]{128}$/.test(signature))throw new UnauthorizedException('Invalid payment signature');
    const wrapper=body as {type?:unknown;obj?:Record<string,unknown>};
    if(wrapper?.type!=='TRANSACTION'||!wrapper.obj||typeof wrapper.obj!=='object')throw new BadRequestException('Invalid transaction callback');
    const o=wrapper.obj;
    const canonical=fields.map(k=>String(field(o,k)??'')).join('');
    const expected=createHmac('sha512',c.hmac).update(canonical).digest();
    if(!timingSafeEqual(expected,Buffer.from(signature,'hex')))throw new UnauthorizedException('Invalid payment signature');
    const orderId=field(o,'order.id'),id=field(o,'id'),amount=field(o,'amount_cents'),currency=field(o,'currency');
    if(typeof id!=='number'||!Number.isSafeInteger(id)||id<=0||typeof orderId!=='number'||!Number.isSafeInteger(orderId)||orderId<=0||
      typeof amount!=='number'||!Number.isInteger(amount)||amount<0||amount>2147483647||typeof currency!=='string'||! /^[A-Z]{3}$/.test(currency))throw new BadRequestException('Invalid verified transaction');
    const flags=['success','pending','error_occured','has_parent_transaction','is_auth','is_capture','is_refunded','is_voided','is_standalone_payment'];
    if(flags.some(k=>typeof field(o,k)!=='boolean'))throw new BadRequestException('Invalid transaction flag');
    // Only immediate standalone capture is supported. Refunds, authorization-only and parent transactions require review.
    let outcome:VerifiedPaymentEvent['outcome']='review';
    if(o.integration_id===c.integration&&o.is_standalone_payment===true&&!o.has_parent_transaction&&!o.is_auth&&!o.is_capture&&!o.is_refunded&&!o.is_voided&&!o.pending){
      if(o.success&&!o.error_occured)outcome='captured';
      else if(!o.success)outcome='declined';
    }
    return {provider:'paymob',providerOrderId:String(orderId),reference:'paymob:'+id,amountMinor:amount,currency,outcome,signatureHash:createHash('sha256').update(expected).digest('hex')};
  }
}
