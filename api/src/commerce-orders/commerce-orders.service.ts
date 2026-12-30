import {assertNoReturnCase} from '../commerce-returns/returns.service';
import {activeBooking,bookingEvent} from '../commerce-shipping/shipping-operations.service';
import {resolveCheckoutOffer,recordBundle,BundleLine} from '../commerce-bundles/bundle-pricing';
import {promotionLock,recordPromotion} from '../commerce-promotions/promotion-pricing';
import {queueShippingEmail} from '../storefront/shipping-notification';
import { BadRequestException, ConflictException, Injectable, NotFoundException, ServiceUnavailableException } from '@nestjs/common';
import { createHash } from 'node:crypto';
import { DataSource, EntityManager } from 'typeorm';
import { CommerceReservationsService } from '../warehouse/commerce-reservations.service';
import { PaymentProvider, PaymobPaymentProvider } from './payment-provider';
import { egyptRegion, shippingRegionCatalog } from './shipping-regions';

import { resolveAffiliate,recordAffiliate,priceAffiliate } from '../marketing/affiliates/affiliate-pricing';
const MAX=2147483647;
const STATES=['awaiting_payment','confirmed','fulfilled','cancelled','expired'] as const;
type LineInput={productId:number;quantity:number;expectedUnitPriceMinor:number};
type CreateInput={requestKey:string;customerName:string;customerPhone:string;customerEmail?:string;shippingAddress:string;shippingCity:string;shippingGovernorate:string;shippingMinor:number;shippingMode?:'manual'|'zone';paymentMethod?:'prepaid'|'cod';items:LineInput[]};
type Action='confirm'|'cancel'|'refund-cancel'|'fulfill'|'pack'|'dispatch'|'out-for-delivery'|'deliver'|'fail'|'return'|'refund-return';
const statusSql="CASE WHEN o.state='awaiting_payment' AND r.status='held' AND r.expires_at<=statement_timestamp() THEN 'expired' ELSE o.state END";
const listSql=`SELECT o.id, 'KORA-'||lpad(o.id::text,GREATEST(7,length(o.id::text)),'0') AS "orderNumber",
  o.customer_name AS "customerName", o.currency, o.total_minor AS "totalMinor", o.payment_status AS "paymentStatus",o.payment_method AS "paymentMethod",(SELECT status FROM commerce_shipments WHERE order_id=o.id) AS "shipmentStatus",
  ${statusSql} AS status, EXISTS(SELECT 1 FROM commerce_guest_checkouts g WHERE g.order_id=o.id) AS "guestOrder", o.created_at AS "createdAt", r.expires_at AS "expiresAt"
  FROM commerce_orders o JOIN commerce_stock_reservations r ON r.reference=o.reservation_reference`;
function integer(v:unknown,field:string,min=1,max=MAX):number {
  if(typeof v!=='number'||!Number.isInteger(v)||v<min||v>max)throw new BadRequestException('Invalid '+field);
  return v;
}
function str(v:unknown,field:string,max:number):string {
  if(typeof v!=='string'||!v.trim()||v.trim().length>max||/[\u0000-\u001f]/.test(v))throw new BadRequestException('Invalid '+field);
  return v.trim();
}
function parse(dto:CreateInput){
  const key=str(dto?.requestKey,'request key',36).toLowerCase();
  if(!/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/.test(key))throw new BadRequestException('Invalid request key');
  if(!Array.isArray(dto.items)||!dto.items.length||dto.items.length>50)throw new BadRequestException('Choose 1–50 distinct SKUs');
  const items=dto.items.map(i=>({productId:integer(i?.productId,'product'),quantity:integer(i?.quantity,'quantity',1,100000),
    expectedUnitPriceMinor:integer(i?.expectedUnitPriceMinor,'expected retail price')})).sort((a,b)=>a.productId-b.productId);
  if(new Set(items.map(i=>i.productId)).size!==items.length)throw new BadRequestException('Duplicate product');
  const customerEmail=dto.customerEmail?str(dto.customerEmail,'email',254):null;
  if(customerEmail&&!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(customerEmail))throw new BadRequestException('Invalid email');
  const customerPhone=str(dto.customerPhone,'phone',40);
  if(!/^[+0-9 ()-]{6,40}$/.test(customerPhone)||customerPhone.replace(/\D/g,'').length<6)throw new BadRequestException('Invalid phone');
  if(dto.shippingMode!==undefined&&!['manual','zone'].includes(dto.shippingMode))throw new BadRequestException('Invalid shipping mode');
  if(dto.paymentMethod!==undefined&&!['prepaid','cod'].includes(dto.paymentMethod))throw new BadRequestException('Invalid payment method');
  return {requestKey:key,customerName:str(dto.customerName,'customer name',160),customerPhone,customerEmail,
    shippingAddress:str(dto.shippingAddress,'shipping address',500),shippingCity:str(dto.shippingCity,'city',100),
    shippingGovernorate:str(dto.shippingGovernorate,'governorate',100),shippingMinor:integer(dto.shippingMinor,'shipping amount',0),items,
    ...(dto.shippingMode==='zone'?{shippingMode:'zone' as const}:{}),...(dto.paymentMethod==='cod'?{paymentMethod:'cod' as const}:{})};
}
@Injectable()
export class CommerceOrdersService {
  constructor(private readonly db:DataSource,private readonly reservations:CommerceReservationsService) {}
  private readonly provider:PaymentProvider=new PaymobPaymentProvider();
  private async history(m:EntityManager,id:number,action:string,userId:number|null){
    await m.query('INSERT INTO commerce_order_history(order_id,action,actor_id) VALUES($1,$2,$3)',[id,action,userId]);
  }
  private async recordPayment(m:EntityManager,o:{id:number;total_minor:number;payment_method:string},kind:'capture'|'refund',reference:string,userId:number){
    const provider=kind==='capture'&&o.payment_method==='cod'?'cod':'manual';
    await m.query(`INSERT INTO commerce_payment_transactions(order_id,kind,provider,external_reference,amount_minor,currency,source,actor_id)
      VALUES($1,$2,$3,$4,$5,'EGP','staff',$6)`,[o.id,kind,provider,reference,o.total_minor,userId]);
  }
  async settleCod(id:number,body:unknown,userId:number){
    integer(id,'order ID');
    const b=(body??{}) as {reference?:unknown;grossMinor?:unknown;feeMinor?:unknown;netMinor?:unknown};
    const reference=str(b.reference,'courier settlement reference',160);
    const gross=integer(b.grossMinor,'gross collected amount'),fee=integer(b.feeMinor,'courier fee',0),net=integer(b.netMinor,'net received amount',0);
    if(gross-fee!==net)throw new BadRequestException('Gross less fee must equal net received');
    return this.db.transaction('READ COMMITTED',async m=>{
      const [o]=await m.query('SELECT * FROM commerce_orders WHERE id=$1 FOR UPDATE',[id]);
      if(!o)throw new NotFoundException('Online order not found');
      const [existing]=await m.query('SELECT * FROM commerce_cod_settlements WHERE order_id=$1',[id]);
      if(existing){
        if(existing.settlement_reference!==reference||existing.gross_minor!==gross||existing.fee_minor!==fee||existing.net_minor!==net)throw new ConflictException('COD settlement already recorded with different details');
        return this.read(m,id);
      }
      const [capture]=await m.query("SELECT amount_minor FROM commerce_payment_transactions WHERE order_id=$1 AND kind='capture' AND provider='cod'",[id]);
      const [shipment]=await m.query('SELECT courier FROM commerce_shipments WHERE order_id=$1',[id]);
      if(o.payment_method!=='cod'||!capture||!shipment?.courier)throw new ConflictException('Record verified COD collection before settlement');
      if(gross!==capture.amount_minor||gross!==o.total_minor)throw new ConflictException('Settlement gross must equal the collected order total');
      await m.query(`INSERT INTO commerce_cod_settlements(order_id,courier,settlement_reference,gross_minor,fee_minor,net_minor,actor_id)
        VALUES($1,$2,$3,$4,$5,$6,$7)`,[id,shipment.courier,reference,gross,fee,net,userId]);
      return this.read(m,id);
    });
  }
  // Sandbox only. A durable attempt is created before the network call so an ambiguous response cannot create a second checkout.
  // Guest opt-in is separate from the staff sandbox. Never enable on a production runtime.
  guestPaymobAvailable():boolean {
    if(!['development','test'].includes(process.env.NODE_ENV??'')||process.env.COMMERCE_GUEST_PAYMOB_TEST_ENABLED!=='true')return false;
    try{
      this.provider.assertReady();
      const redirect=new URL(process.env.PAYMOB_REDIRECTION_URL!);
      const callback=new URL(process.env.PAYMOB_NOTIFICATION_URL!);
      const productionHosts=['korafc.com','www.korafc.com','world.korafc.com'];
      const hosts=(process.env.COMMERCE_CHECKOUT_TURNSTILE_HOSTS??'').split(',').map(h=>h.trim().toLowerCase());
      return redirect.protocol==='https:' && !redirect.username && !redirect.password && !redirect.search && !redirect.hash &&
        redirect.pathname==='/payment-return.php' && hosts.includes(redirect.hostname) &&
        !productionHosts.includes(redirect.hostname) && callback.protocol==='https:' &&
        !callback.username && !callback.password && !callback.search && !callback.hash &&
        ['/api/commerce-payment-webhooks/paymob','/commerce-payment-webhooks/paymob'].includes(callback.pathname) &&
        !productionHosts.includes(callback.hostname);
    }catch{return false;}
  }
  async startGuestCheckout(id:number){
    if(!this.guestPaymobAvailable())throw new ServiceUnavailableException('Guest Paymob sandbox is disabled');
    return this.startCheckout(id,null);
  }
  async startCheckout(id:number,userId:number|null){
    integer(id,'order ID');
    this.provider.assertReady();
    const input=await this.db.transaction('READ COMMITTED',async m=>{
      const [o]=await m.query('SELECT * FROM commerce_orders WHERE id=$1 FOR UPDATE',[id]);
      if(!o)throw new NotFoundException('Online order not found');
      const [r]=await m.query("SELECT floor(extract(epoch from expires_at-clock_timestamp()))::int AS seconds,status FROM commerce_stock_reservations WHERE reference=$1",[o.reservation_reference]);
      if(o.payment_method!=='prepaid'||o.state!=='awaiting_payment'||o.payment_status!=='pending'||r?.status!=='held'||r.seconds<60)throw new ConflictException('Order is not eligible for checkout');
      if(!o.customer_email)throw new BadRequestException('Customer email is required for Paymob checkout');
      const [existing]=await m.query('SELECT order_id FROM commerce_payment_attempts WHERE order_id=$1',[id]);
      if(existing)throw new ConflictException('Checkout already requested; review the existing attempt before taking further payment');
      await m.query("INSERT INTO commerce_payment_attempts(order_id,provider,status,amount_minor,actor_id) VALUES($1,'paymob','creating',$2,$3)",[id,o.total_minor,userId]);
      return {orderId:id,amountMinor:o.total_minor,expiresIn:r.seconds-30,customerName:o.customer_name,customerEmail:o.customer_email,customerPhone:o.customer_phone,address:o.shipping_address,city:o.shipping_city,governorate:o.shipping_governorate};
    });
    try {
      const session=await this.provider.createCheckout(input);
      await this.db.query("UPDATE commerce_payment_attempts SET provider_order_id=$2,status='checkout_ready' WHERE order_id=$1",[id,session.providerOrderId]);
      // Do not store or expose the client secret in order details or logs.
      return {checkoutUrl:session.checkoutUrl};
    } catch {
      await this.db.query("UPDATE commerce_payment_attempts SET status='review' WHERE order_id=$1 AND status='creating'",[id]);
      throw new ServiceUnavailableException('Checkout creation uncertain; review provider dashboard before retrying payment');
    }
  }
  async paymentWebhook(body:unknown,signature:unknown){
    const ev=this.provider.verify(body,signature);
    return this.db.transaction('READ COMMITTED',async m=>{
      // Only a signed provider order identifier can correlate a callback. Never trust merchant_order_id or a browser redirect.
      const [attempt]=await m.query('SELECT order_id FROM commerce_payment_attempts WHERE provider_order_id=$1',[ev.providerOrderId]);
      if(!attempt)throw new NotFoundException('Unknown provider order; retry after checkout creation');
      const [o]=await m.query('SELECT * FROM commerce_orders WHERE id=$1 FOR UPDATE',[attempt.order_id]);
      const [a]=await m.query('SELECT * FROM commerce_payment_attempts WHERE order_id=$1 FOR UPDATE',[o.id]);
      const [previous]=await m.query('SELECT outcome FROM commerce_payment_events WHERE signature_hash=$1',[ev.signatureHash]);
      if(previous)return {outcome:previous.outcome};
      let outcome:string=ev.outcome;
      const [capture]=await m.query("SELECT provider,external_reference FROM commerce_payment_transactions WHERE order_id=$1 AND kind='capture'",[o.id]);
      if(ev.amountMinor!==a.amount_minor||ev.amountMinor!==o.total_minor||ev.currency!=='EGP')outcome='review_amount';
      else if(ev.outcome==='captured'){
        if(capture?.provider==='paymob'&&capture.external_reference===ev.reference)outcome='captured';
        else if(a.status==='review'||capture||o.payment_method!=='prepaid'||o.state!=='awaiting_payment'||o.payment_status!=='pending')outcome='review_order';
        else {
          const [r]=await m.query("SELECT status,expires_at>clock_timestamp() AS live FROM commerce_stock_reservations WHERE reference=$1",[o.reservation_reference]);
          if(r?.status!=='held'||!r.live)outcome='review_expired';
          else {
            // Attribution is the initiating staff member on the stock reservation; payment history itself is system-authored.
            await m.query('SAVEPOINT payment_reservation');
            try {await this.reservations.transitionInTransaction(m,o.reservation_reference,'confirm',a.actor_id,true);await m.query('RELEASE SAVEPOINT payment_reservation');}
            catch(e){if(e instanceof ConflictException){await m.query('ROLLBACK TO SAVEPOINT payment_reservation');await m.query('RELEASE SAVEPOINT payment_reservation');outcome='review_reservation';}else throw e;}
            if(outcome==='captured'){
              await m.query("INSERT INTO commerce_payment_transactions(order_id,kind,provider,external_reference,amount_minor,currency,source) VALUES($1,'capture','paymob',$2,$3,'EGP','webhook')",[o.id,ev.reference,ev.amountMinor]);
              await m.query("UPDATE commerce_orders SET state='confirmed',payment_status='paid',payment_reference=$2,updated_at=clock_timestamp() WHERE id=$1",[o.id,ev.reference]);
              await this.history(m,o.id,'payment_recorded',null);
            }
          }
        }
      }
      await m.query(`INSERT INTO commerce_payment_events(order_id,provider,provider_order_id,transaction_reference,signature_hash,amount_minor,currency,outcome)
        VALUES($1,$2,$3,$4,$5,$6,$7,$8)`,[o.id,ev.provider,ev.providerOrderId,ev.reference,ev.signatureHash,ev.amountMinor,ev.currency,outcome]);
      const status=a.status==='review'?'review':outcome==='captured'?'captured':outcome==='declined'?(a.status==='captured'?'captured':'declined'):'review';
      await m.query('UPDATE commerce_payment_attempts SET status=$2 WHERE order_id=$1',[o.id,status]);
      return {outcome};
    });
  }
  shippingRegions(){return shippingRegionCatalog();}
  private async ratesWithRegions(m:Pick<EntityManager,'query'>){
    const rates=await m.query('SELECT id,governorate,rate_minor AS "rateMinor",free_from_minor AS "freeFromMinor",active,revision FROM commerce_shipping_rates ORDER BY governorate');
    return rates.map((r:{governorate:string})=>({...r,country:'EG',regionName:egyptRegion(r.governorate)?.value??null}));
  }
  async shippingRates(){return this.ratesWithRegions(this.db);}
  async saveShippingRate(body:unknown,userId:number){
    const b=(body??{}) as {country?:unknown;governorate?:unknown;rateMinor?:unknown;freeFromMinor?:unknown;active?:unknown;revision?:unknown};
    const governorate=str(b.governorate,'governorate',100),key=governorate.toLowerCase().replace(/\s+/g,' ');
    const rate=integer(b.rateMinor,'shipping rate',0),free=b.freeFromMinor===null?null:integer(b.freeFromMinor,'free shipping threshold');
    const revision=integer(b.revision,'rate revision',0);
    if(typeof b.active!=='boolean')throw new BadRequestException('Invalid active flag');
    if(b.country!==undefined&&b.country!=='EG')throw new BadRequestException('Only Egypt shipping is supported');
    const region=egyptRegion(governorate);
    // New structured clients choose a canonical governorate. Keep old API clients and existing rate identities compatible.
    if(b.country==='EG'&&revision===0&&region?.value!==governorate)throw new BadRequestException('Select a governorate from the list');
    return this.db.transaction(async m=>{
      await m.query("SELECT pg_advisory_xact_lock(hashtextextended('commerce-shipping:'||$1,0))",[region?.value.toLowerCase()??key]);
      const [old]=await m.query('SELECT id,revision FROM commerce_shipping_rates WHERE governorate_key=$1 FOR UPDATE',[key]);
      if((old?.revision??0)!==revision)throw new ConflictException('Shipping rate changed; refresh');
      if(!old&&region){
        const existing:{governorate:string}[]=await m.query('SELECT governorate FROM commerce_shipping_rates');
        if(existing.some(r=>egyptRegion(r.governorate)?.value===region.value))throw new ConflictException('A shipping rate already exists for this governorate; edit the existing rate');
      }
      if(old)await m.query('UPDATE commerce_shipping_rates SET governorate=$2,rate_minor=$3,free_from_minor=$4,active=$5,revision=revision+1,updated_by_id=$6,updated_at=NOW() WHERE id=$1',[old.id,governorate,rate,free,b.active,userId]);
      else await m.query('INSERT INTO commerce_shipping_rates(governorate,governorate_key,rate_minor,free_from_minor,active,updated_by_id) VALUES($1,$2,$3,$4,$5,$6)',[governorate,key,rate,free,b.active,userId]);
      return this.ratesWithRegions(m);
    });
  }
  async quoteInTransaction(m:EntityManager,governorate:string,subtotal:number,lock=false){
    const [rate]=await m.query('SELECT id,governorate,rate_minor,free_from_minor,revision FROM commerce_shipping_rates WHERE governorate_key=$1 AND active'+(lock?' FOR SHARE':''),[governorate.toLowerCase().replace(/\s+/g,' ')]);
    if(!rate)throw new BadRequestException('No active shipping rate for this governorate');
    return {rateId:rate.id,governorate:rate.governorate,revision:rate.revision,shippingMinor:rate.free_from_minor!==null&&subtotal>=rate.free_from_minor?0:rate.rate_minor};
  }
  shippingQuote(governorate:string,subtotal:string){
    return this.db.transaction(m=>this.quoteInTransaction(m,str(governorate,'governorate',100),integer(Number(subtotal),'subtotal')));
  }
  async list(status?:string,before?:string,queue?:string){
    if(queue&&queue!=='shipping'&&queue!=='payments')throw new BadRequestException('Invalid order queue');
    if(status&&!STATES.includes(status as typeof STATES[number]))throw new BadRequestException('Invalid order status');
    const cursor=before===undefined?null:integer(Number(before),'page cursor');
    const rows=await this.db.query(listSql+` WHERE ($1::text IS NULL OR (${statusSql})=$1) AND ($2::int IS NULL OR o.id<$2)
      AND ($3::text IS NULL OR ($3='shipping' AND (o.state IN ('confirmed','fulfilled') OR EXISTS(SELECT 1 FROM commerce_shipments s WHERE s.order_id=o.id)))
        OR ($3='payments' AND (o.payment_status<>'pending' OR (${statusSql}) IN ('confirmed','fulfilled','awaiting_payment')
          OR EXISTS(SELECT 1 FROM commerce_payment_attempts a WHERE a.order_id=o.id AND a.status IN ('review','creating','checkout_ready','declined')))))
      ORDER BY o.id DESC LIMIT 51`,[status||null,cursor,queue||null]);
    return {orders:rows.slice(0,50),nextBefore:rows.length>50?rows[49].id:null};
  }
  private async read(m:EntityManager,id:number){
    const [summary]=await m.query(listSql+' WHERE o.id=$1',[id]);
    if(!summary)throw new NotFoundException('Online order not found');
    const [detail]=await m.query(`SELECT customer_phone AS "customerPhone", customer_email AS "customerEmail",
      shipping_address AS "shippingAddress", shipping_city AS "shippingCity", shipping_governorate AS "shippingGovernorate",
      shipping_country AS "shippingCountry", subtotal_minor AS "subtotalMinor", shipping_minor AS "shippingMinor", discount_minor AS "discountMinor",
      payment_reference AS "paymentReference", refund_reference AS "refundReference", cancel_reason AS "cancelReason",
      reservation_reference AS "reservationReference",shipping_mode AS "shippingMode",shipping_workflow AS "shippingWorkflow",updated_at AS "updatedAt" FROM commerce_orders WHERE id=$1`,[id]);
    const lines=await m.query(`SELECT product_id AS "productId",article_number AS "articleNumber",product_name AS "productName",size_label AS "sizeLabel",
      color_label AS "colorLabel",quantity,unit_price_minor AS "unitPriceMinor",line_total_minor AS "lineTotalMinor",price_list_code AS "priceListCode"
      FROM commerce_order_lines WHERE order_id=$1 ORDER BY product_id`,[id]);
    const history=await m.query(`SELECT h.action,h.occurred_at AS "occurredAt",u.name AS actor FROM commerce_order_history h LEFT JOIN users u ON u.id=h.actor_id
      WHERE h.order_id=$1 ORDER BY h.id`,[id]);
    const locations=await m.query(`SELECT l.product_id AS "productId",w.name AS "warehouseName",loc.code AS "locationCode",l.quantity
      FROM commerce_stock_reservation_lines l JOIN warehouse_locations loc ON loc.id=l.location_id
      JOIN warehouse_sites w ON w.id=loc.warehouse_id WHERE l.reference=$1 ORDER BY l.product_id,l.location_id`,[detail.reservationReference]);
    const [shipment]=await m.query(`SELECT status,courier,tracking_number AS "trackingNumber",failure_reason AS "failureReason",return_note AS "returnNote",
      restocked,packed_at AS "packedAt",dispatched_at AS "dispatchedAt",out_for_delivery_at AS "outForDeliveryAt",delivered_at AS "deliveredAt",returned_at AS "returnedAt" FROM commerce_shipments WHERE order_id=$1`,[id]);
    const payments=await m.query(`SELECT t.id,t.kind,t.provider,t.external_reference AS "reference",t.amount_minor AS "amountMinor",t.currency,t.source,
      t.recorded_at AS "recordedAt",u.name AS actor FROM commerce_payment_transactions t LEFT JOIN users u ON u.id=t.actor_id WHERE t.order_id=$1 ORDER BY t.id`,[id]);
    const [codSettlement]=await m.query(`SELECT s.courier,s.settlement_reference AS "reference",s.gross_minor AS "grossMinor",s.fee_minor AS "feeMinor",s.net_minor AS "netMinor",
      s.recorded_at AS "recordedAt",u.name AS actor FROM commerce_cod_settlements s LEFT JOIN users u ON u.id=s.actor_id WHERE s.order_id=$1`,[id]);
    const [paymentAttempt]=await m.query('SELECT provider,status,provider_order_id AS "providerOrderId",created_at AS "createdAt" FROM commerce_payment_attempts WHERE order_id=$1',[id]);
    const paymentEvents=await m.query('SELECT transaction_reference AS "reference",amount_minor AS "amountMinor",currency,outcome,received_at AS "receivedAt" FROM commerce_payment_events WHERE order_id=$1 ORDER BY id',[id]);
    const [confirmationEmail]=await m.query('SELECT status,attempts,updated_at AS "updatedAt",failure_code AS "failureCode" FROM commerce_guest_order_emails WHERE order_id=$1',[id]);
    const shippingEmails=await m.query('SELECT event,status,attempts,updated_at AS "updatedAt",failure_code AS "failureCode" FROM commerce_guest_shipping_emails WHERE order_id=$1 ORDER BY created_at,event',[id]);
    const [promotion]=await m.query('SELECT name,code,discount_minor AS "discountMinor",shipping_discount_minor AS "shippingDiscountMinor" FROM commerce_promotion_redemptions WHERE order_id=$1',[id]);
    const booking=await activeBooking(m,id);
    const [returnState]=await m.query("SELECT EXISTS(SELECT 1 FROM commerce_return_cases WHERE order_id=$1 AND status<>'rejected') AS managed",[id]);
    const shippingBooking=booking?{id:booking.id,providerName:booking.provider_name,trackingNumber:booking.tracking_number,status:booking.status}:null;
    let testCheckoutAvailable=false;
    try{this.provider.assertReady();testCheckoutAvailable=true;}catch{/* disabled by default */}
    const [bundle]=await m.query('SELECT name_en AS "nameEn",name_ar AS "nameAr",sets,discount_minor AS "discountMinor" FROM commerce_bundle_redemptions WHERE order_id=$1',[id]);
    return {...summary,...detail,lines,history,locations,shipment:shipment??null,shippingBooking,returnsManaged:returnState.managed,payments,codSettlement:codSettlement??null,paymentAttempt:paymentAttempt??null,paymentEvents,confirmationEmail:confirmationEmail??null,shippingEmails,promotion:promotion??null,bundle:bundle??null,testCheckoutAvailable};
  }
  get(id:number){integer(id,'order ID');return this.db.transaction('REPEATABLE READ',m=>this.read(m,id));}
  async create(dto:CreateInput,userId:number){
    return this.db.transaction('READ COMMITTED',m=>this.createInTransaction(m,dto,userId));
  }
  // The guest workflow owns this transaction and validates the public catalog after the core locks.
  async createInTransaction(m:EntityManager,dto:CreateInput,userId:number|null,guestValidate?:(m:EntityManager)=>Promise<void>,referral?:{code:string;expectedDiscountMinor:number},promotion?:{code?:string;expectedKey:string|null;expectedDiscountMinor:number;lines:()=>BundleLine[]}){
      const input=parse(dto),hash=createHash('sha256').update(JSON.stringify(input)).digest('hex');
      await m.query("SELECT pg_advisory_xact_lock(hashtextextended('commerce-order:'||$1,0))",[input.requestKey]);
      const [old]=await m.query('SELECT id,request_hash FROM commerce_orders WHERE request_key=$1',[input.requestKey]);
      if(old){if(guestValidate)throw new ConflictException('Checkout request already exists');if(old.request_hash!==hash)throw new ConflictException('Order request key already used for different details');return this.read(m,old.id);}
      if((referral||promotion)&&!guestValidate||referral&&promotion)throw new BadRequestException('Referral is only available in guest checkout');
      // Lock campaign terms before inventory, matching campaign gift lock order.
      if(promotion)await promotionLock(m);
      const terms=await resolveAffiliate(m,referral?.code,1,true);
      const reference='order:'+input.requestKey;
      await this.reservations.reserveInTransaction(m,{reference,items:input.items.map(i=>({productId:i.productId,quantity:i.quantity}))},userId,true);
      // Reservation locked every product before we read its authoritative retail price.
      const priced:{item:LineInput;article:string;name:string;size:string|null;color:string|null;amount:number;total:number}[]=[];
      let subtotal=0;
      for(const item of input.items){
        const [p]=await m.query(`SELECT p.article_number,p.name,CASE WHEN v.group_id IS NULL THEN p.size ELSE v.size_label END AS size,
          v.color_label AS color,pp.amount_minor FROM products p
          JOIN price_lists l ON l.code='EG-RETAIL-EGP' AND l.is_active AND l.channel='retail' AND l.market_code='EG'
            AND l.currency='EGP' AND l.tax_treatment='inclusive' AND l.minor_unit_exponent=2
          JOIN product_prices pp ON pp.product_id=p.id AND pp.price_list_id=l.id
          LEFT JOIN product_group_variants v ON v.product_id=p.id WHERE p.id=$1 AND p.is_active FOR SHARE OF l,pp`,[item.productId]);
        if(!p||!p.amount_minor)throw new ConflictException('Retail price not ready for SKU '+item.productId);
        if(p.amount_minor!==item.expectedUnitPriceMinor)throw new ConflictException('Retail price changed for SKU '+item.productId+'; refresh the quote');
        const total=p.amount_minor*item.quantity;
        subtotal+=total;
        if(!Number.isSafeInteger(subtotal)||subtotal>MAX||subtotal+input.shippingMinor>MAX)throw new BadRequestException('Order total is too large');
        priced.push({item,article:p.article_number,name:p.name,size:p.size,color:p.color,amount:p.amount_minor,total});
      }
      const affiliate=terms?priceAffiliate(terms,subtotal):null;
      if(promotion&&guestValidate)await guestValidate(m);
      const promo=promotion?await resolveCheckoutOffer(m,promotion.code,promotion.lines(),subtotal,input.customerPhone,n=>this.quoteInTransaction(m,input.shippingGovernorate,n,true)):null;
      const discount=affiliate?.discountMinor??promo?.applied?.discountMinor??promo?.bundle?.discountMinor??0;
      if(promotion&&((promo?.applied?.key??promo?.bundle?.key??null)!==promotion.expectedKey||discount!==promotion.expectedDiscountMinor))throw new ConflictException('Promotion changed; refresh the quote');
      if(referral&&discount!==referral.expectedDiscountMinor)throw new ConflictException('Referral discount changed; refresh the quote');
      const rate=promo?.shipping??(input.shippingMode==='zone'?await this.quoteInTransaction(m,input.shippingGovernorate,subtotal-discount,true):null);
      if(rate&&rate.shippingMinor!==input.shippingMinor)throw new ConflictException('Shipping quote changed; refresh');
      if(!promotion&&guestValidate)await guestValidate(m);
      const cod=input.paymentMethod==='cod',confirmCod=cod;
      if(confirmCod)await this.reservations.transitionInTransaction(m,reference,'confirm',userId,true);
      const [order]=await m.query(`INSERT INTO commerce_orders(request_key,request_hash,reservation_reference,customer_name,customer_phone,customer_email,
        shipping_address,shipping_city,shipping_governorate,subtotal_minor,shipping_minor,total_minor,created_by_id,payment_method,state,shipping_mode,shipping_rate_id,shipping_rate_revision,discount_minor)
        VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19) RETURNING id`,[input.requestKey,hash,reference,input.customerName,input.customerPhone,input.customerEmail,
        input.shippingAddress,input.shippingCity,input.shippingGovernorate,subtotal,input.shippingMinor,subtotal-discount+input.shippingMinor,userId,cod?'cod':'prepaid',confirmCod?'confirmed':'awaiting_payment',input.shippingMode??'manual',rate?.rateId??null,rate?.revision??null,discount]);
      for(const p of priced)await m.query(`INSERT INTO commerce_order_lines(order_id,product_id,article_number,product_name,size_label,color_label,quantity,unit_price_minor,line_total_minor,price_list_code)
        VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,'EG-RETAIL-EGP')`,[order.id,p.item.productId,p.article,p.name,p.size,p.color,p.item.quantity,p.amount,p.total]);
      await recordAffiliate(m,order.id,affiliate);
      await recordPromotion(m,order.id,promo?.applied??null);
      await recordBundle(m,order.id,promo?.bundle??null);
      await this.history(m,order.id,'created',userId);
      if(confirmCod)await this.history(m,order.id,'cod_confirmed',userId);
      return this.read(m,order.id);
  }
  async transition(id:number,action:Action,body:unknown,userId:number){
    integer(id,'order ID');
    const input=(body??{}) as {reference?:unknown;amountMinor?:unknown;reason?:unknown;courier?:unknown;trackingNumber?:unknown;restock?:unknown};
    const ref=action==='confirm'||action==='refund-cancel'||action==='refund-return'?str(input.reference,'external payment/refund reference',160):null;
    const amount=ref?integer(input.amountMinor,'verified payment/refund amount'):null;
    const reason=action==='cancel'||action==='refund-cancel'?str(input.reason,'cancellation reason',500):null;
    try{return await this.db.transaction('READ COMMITTED',async m=>{
      const [o]=await m.query('SELECT * FROM commerce_orders WHERE id=$1 FOR UPDATE',[id]);
      if(!o)throw new NotFoundException('Online order not found');
      const [shipment]=await m.query('SELECT * FROM commerce_shipments WHERE order_id=$1 FOR UPDATE',[id]);
      if(ref&&amount!==o.total_minor)throw new ConflictException('Verified amount must equal the order total');
      if(action==='pack'||action==='dispatch'){
        const [attempt]=await m.query("SELECT status FROM commerce_payment_attempts WHERE order_id=$1",[id]);
        if(attempt?.status==='review')throw new ConflictException('Gateway payment requires manual reconciliation before shipping');
      }
      if(action==='pack'){
        if(shipment?.status==='packed')return this.read(m,id);
        if(shipment||o.state!=='confirmed')throw new ConflictException('Only a confirmed order can be packed');
        await m.query("INSERT INTO commerce_shipments(order_id,status) VALUES($1,'packed')",[id]);
        await this.history(m,id,'packed',userId);
      }else if(action==='dispatch'){
        const courier=str(input.courier,'courier',100),tracking=str(input.trackingNumber,'tracking number',120);
        const booking=await activeBooking(m,id,true);
        if(booking&&(booking.provider_name!==courier||booking.tracking_number!==tracking))throw new ConflictException('Dispatch must match the active shipping booking');
        if(shipment?.status==='dispatched'&&shipment.courier===courier&&shipment.tracking_number===tracking)return this.read(m,id);
        if(shipment?.status!=='packed'||o.state!=='confirmed')throw new ConflictException('Pack the confirmed order before dispatch');
        await this.reservations.transitionInTransaction(m,o.reservation_reference,'fulfill',userId,true);
        await m.query("UPDATE commerce_orders SET state='fulfilled',updated_at=clock_timestamp() WHERE id=$1",[id]);
        await m.query("UPDATE commerce_shipments SET status='dispatched',courier=$2,tracking_number=$3,dispatched_at=clock_timestamp(),updated_at=clock_timestamp() WHERE order_id=$1",[id,courier,tracking]);
        if(booking){await m.query("UPDATE commerce_shipping_bookings SET status='handed_off',revision=revision+1,updated_at=clock_timestamp() WHERE id=$1",[booking.id]);await bookingEvent(m,booking.id,'handed_off',userId);}
        await this.history(m,id,'dispatched',userId);
      }else if(action==='out-for-delivery'){
        if(shipment?.status==='out_for_delivery')return this.read(m,id);
        if(shipment?.status!=='dispatched')throw new ConflictException('Only dispatched shipments can be out for delivery');
        await m.query("UPDATE commerce_shipments SET status='out_for_delivery',out_for_delivery_at=clock_timestamp(),updated_at=clock_timestamp() WHERE order_id=$1",[id]);
        await this.history(m,id,'out_for_delivery',userId);
      }else if(action==='deliver'||action==='fail'){
        const target=action==='deliver'?'delivered':'failed';
        const failure=action==='fail'?str(input.reason,'delivery failure reason',500):null;
        if(shipment?.status===target&&shipment.failure_reason===failure)return this.read(m,id);
        if(!['dispatched','out_for_delivery'].includes(shipment?.status))throw new ConflictException('Only dispatched or out-for-delivery shipments can be delivered or marked failed');
        await m.query("UPDATE commerce_shipments SET status=$2::varchar,failure_reason=$3,delivered_at=CASE WHEN $2::varchar='delivered' THEN clock_timestamp() ELSE NULL END,updated_at=clock_timestamp() WHERE order_id=$1",[id,target,failure]);
        await this.history(m,id,action==='deliver'?'delivered':'delivery_failed',userId);
      }else if(action==='return'){
        await assertNoReturnCase(m,id);
        const note=str(input.reason,'return inspection note',500);
        if(typeof input.restock!=='boolean')throw new BadRequestException('Explicit restock decision required');
        if(shipment?.status==='returned'&&shipment.restocked===input.restock&&shipment.return_note===note)return this.read(m,id);
        if(!shipment||!['failed','delivered'].includes(shipment.status)||o.state!=='fulfilled')throw new ConflictException('Only failed or delivered shipments can be returned');
        if(input.restock){
          // All units must have physically returned and passed inspection; stock is unallocated.
          const lines=await m.query(`SELECT r.product_id,r.location_id,r.quantity,l.warehouse_id,(l.is_active AND w.is_active AND p.is_active) AS eligible
            FROM commerce_stock_reservation_lines r JOIN warehouse_locations l ON l.id=r.location_id JOIN warehouse_sites w ON w.id=l.warehouse_id
            JOIN products p ON p.id=r.product_id WHERE r.reference=$1 ORDER BY r.product_id,r.location_id`,[o.reservation_reference]);
          if(!lines.length||lines.some((l:{eligible:boolean})=>!l.eligible))throw new ConflictException('Original stock location or SKU inactive; review return manually');
          for(const l of lines){
            await m.query('INSERT INTO warehouse_stock(location_id,product_id,quantity) VALUES($1,$2,0) ON CONFLICT DO NOTHING',[l.location_id,l.product_id]);
            await m.query('UPDATE warehouse_stock SET quantity=quantity+$3 WHERE location_id=$1 AND product_id=$2',[l.location_id,l.product_id,l.quantity]);
            await m.query(`INSERT INTO warehouse_movements(warehouse_id,location_id,product_id,quantity_change,movement_type,reference,notes,performed_by_id)
              VALUES($1,$2,$3,$4,'return',$5,$6,$7)`,[l.warehouse_id,l.location_id,l.product_id,l.quantity,'WEB-RETURN-'+id,'Inspected online order return',userId]);
          }
        }
        await m.query("UPDATE commerce_shipments SET status='returned',return_note=$2,restocked=$3,returned_at=clock_timestamp(),updated_at=clock_timestamp() WHERE order_id=$1",[id,note,input.restock]);
        await this.history(m,id,'returned',userId);
      }else if(action==='refund-return'){
        await assertNoReturnCase(m,id);
        if(o.payment_status==='refunded'&&o.refund_reference===ref&&shipment?.status==='returned')return this.read(m,id);
        if(shipment?.status!=='returned'||o.payment_status!=='paid')throw new ConflictException('Only paid returned shipments can have a refund recorded');
        await m.query("UPDATE commerce_orders SET payment_status='refunded',refund_reference=$2,updated_at=clock_timestamp() WHERE id=$1",[id,ref]);
        await this.recordPayment(m,o,'refund',ref!,userId);
        await this.history(m,id,'return_refund_recorded',userId);
      }else if(action==='confirm'){
        if(o.payment_status==='paid'&&o.payment_reference===ref)return this.read(m,id);
        if(o.payment_method==='cod'){
          const [closedUnpaid]=await m.query("SELECT 1 FROM commerce_return_cases r WHERE r.order_id=$1 AND r.status='completed' AND NOT EXISTS(SELECT 1 FROM commerce_payment_transactions t WHERE t.return_case_id=r.id) LIMIT 1",[id]);
          if(closedUnpaid)throw new ConflictException('Return closed without payment; review settlement manually');
          if((shipment?.status!=='delivered'&&!(shipment?.status==='returned'&&shipment.delivered_at&&(await m.query("SELECT 1 FROM commerce_return_cases WHERE order_id=$1 AND status='inspected' LIMIT 1",[id])).length))||o.payment_status!=='pending')throw new ConflictException('COD payment can only be recorded after delivery');
          await m.query("UPDATE commerce_orders SET payment_status='paid',payment_reference=$2,updated_at=clock_timestamp() WHERE id=$1",[id,ref]);
          await this.recordPayment(m,o,'capture',ref!,userId);
        await this.history(m,id,'payment_recorded',userId);
          return this.read(m,id);
        }
        if(o.state!=='awaiting_payment'||o.payment_status!=='pending')throw new ConflictException('Order cannot be confirmed');
        const [attempt]=await m.query('SELECT order_id FROM commerce_payment_attempts WHERE order_id=$1',[id]);
        if(attempt)throw new ConflictException('Gateway checkout exists; reconcile it before manual payment');
        await this.reservations.transitionInTransaction(m,o.reservation_reference,'confirm',userId,true);
        await m.query("UPDATE commerce_orders SET state='confirmed',payment_status='paid',payment_reference=$2,updated_at=clock_timestamp() WHERE id=$1",[id,ref]);
        await this.recordPayment(m,o,'capture',ref!,userId);
        await this.history(m,id,'payment_recorded',userId);
      }else if(action==='fulfill'){
        if(o.state==='fulfilled')return this.read(m,id);
        if(o.state!=='confirmed'||o.payment_status!=='paid')throw new ConflictException('Only a confirmed paid order can be fulfilled');
        if(o.shipping_workflow||shipment)throw new ConflictException('Use packing and dispatch for this order');
        await this.reservations.transitionInTransaction(m,o.reservation_reference,'fulfill',userId,true);
        await m.query("UPDATE commerce_orders SET state='fulfilled',updated_at=clock_timestamp() WHERE id=$1",[id]);
        await this.history(m,id,'fulfilled',userId);
      }else{
        if(o.state==='cancelled'){
          if(o.cancel_reason!==reason||o.refund_reference!==ref)throw new ConflictException('Order already cancelled with different details');
          return this.read(m,id);
        }
        if(action==='cancel'&&(o.payment_status!=='pending'||!(o.state==='awaiting_payment'||(o.state==='confirmed'&&o.payment_method==='cod'))))throw new ConflictException('Paid orders require recorded refund before cancellation');
        if(action==='refund-cancel'&&(o.state!=='confirmed'||o.payment_status!=='paid'))throw new ConflictException('Only an unfulfilled paid order can be refund-cancelled');
        if(await activeBooking(m,id,true))throw new ConflictException('Cancel the active shipping booking before cancelling the order');
        await this.reservations.transitionInTransaction(m,o.reservation_reference,'cancel',userId,true);
        await m.query("UPDATE commerce_orders SET state='cancelled',payment_status=$2,refund_reference=$3,cancel_reason=$4,updated_at=clock_timestamp() WHERE id=$1",
          [id,action==='refund-cancel'?'refunded':'pending',ref,reason]);
        if(shipment?.status==='packed')await m.query("UPDATE commerce_shipments SET status='cancelled',updated_at=clock_timestamp() WHERE order_id=$1",[id]);
        if(action==='refund-cancel')await this.recordPayment(m,o,'refund',ref!,userId);
        await this.history(m,id,action==='refund-cancel'?'refund_recorded':'cancelled',userId);
      }
      await queueShippingEmail(m,id,action);
      await m.query('UPDATE commerce_orders SET updated_at=clock_timestamp() WHERE id=$1',[id]);
      return this.read(m,id);
    });}catch(e){if((e as {code?:string})?.code==='23505')throw new ConflictException('External payment, refund or tracking reference already recorded');throw e;}
  }
}

