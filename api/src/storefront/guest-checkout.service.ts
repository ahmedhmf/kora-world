import {promotionsEnabled} from '../commerce-promotions/promotion-pricing';
import {bundlesEnabled,resolveCheckoutOffer,publicCheckoutOffer} from '../commerce-bundles/bundle-pricing';
import { BadRequestException, ConflictException, Injectable, NotFoundException, ServiceUnavailableException } from '@nestjs/common';
import { createHash, randomBytes, randomUUID } from 'node:crypto';
import { DataSource, EntityManager } from 'typeorm';
import { shippingRegionLabel } from '../commerce-orders/shipping-regions';
import { CommerceOrdersService } from '../commerce-orders/commerce-orders.service';
import { CommerceListingsService } from '../commerce-listings/commerce-listings.service';
import { WarehouseService } from '../warehouse/warehouse.service';
import { Locale } from '../commerce-listings/listing-policy';
import { CartLine, bearerToken, challengeInput, orderInput, quoteInput } from './guest-checkout-policy';
import { TurnstileVerifier } from './turnstile-verifier';

import { resolveAffiliate } from '../marketing/affiliates/affiliate-pricing';
const MAX=2147483647;
const hash=(value:string)=>createHash('sha256').update(value).digest('hex');
type PublicLine={category:string|null;slug:string;productId:number;name:string;size:string|null;color:string|null;quantity:number;unitPriceMinor:number;lineTotalMinor:number};
@Injectable()
export class GuestCheckoutService {
  constructor(private readonly db:DataSource,private readonly orders:CommerceOrdersService,private readonly listings:CommerceListingsService,
    private readonly warehouse:WarehouseService,private readonly turnstile:TurnstileVerifier){}
  private enabled(){
    if(process.env.COMMERCE_STOREFRONT_ENABLED!=='true'||process.env.COMMERCE_CHECKOUT_ENABLED!=='true')throw new NotFoundException('Checkout not available');
  }
  async governorates(){
    this.enabled();
    const rows:{governorate:string}[]=await this.db.query('SELECT governorate FROM commerce_shipping_rates WHERE active ORDER BY governorate');
    return {country:'EG',governorates:rows.map(r=>r.governorate),regions:rows.map(r=>shippingRegionLabel(r.governorate)),paymentMethods:this.orders.guestPaymobAvailable()?['cod','prepaid']:['cod'],promotionsAvailable:promotionsEnabled(),bundlesAvailable:bundlesEnabled()};
  }
  async session(body:unknown){
    this.enabled();
    await this.turnstile.verify(challengeInput(body));
    const token=randomBytes(32).toString('base64url'),requestKey=randomUUID();
    const [row]=await this.db.query(`INSERT INTO commerce_guest_checkouts(request_key,token_hash,expires_at)
      VALUES($1,$2,clock_timestamp()+interval '30 minutes') RETURNING expires_at AS "expiresAt"`,[requestKey,hash(token)]);
    return {checkoutToken:token,expiresAt:row.expiresAt};
  }
  private async price(m:EntityManager,items:CartLine[],locale:Locale,stockCheck:boolean):Promise<PublicLine[]>{
    const projections=new Map<string,Awaited<ReturnType<CommerceListingsService['publishedProjectionInTransaction']>>>();
    const flags=stockCheck?await this.warehouse.onlineStockQuantities(m,items.map(i=>i.productId)):null;
    const lines:PublicLine[]=[];
    let subtotal=0;
    for(const i of items){
      if(!projections.has(i.slug))projections.set(i.slug,await this.listings.publishedProjectionInTransaction(m,i.slug,locale));
      const p=projections.get(i.slug),v=p?.variants.find(x=>x.productId===i.productId);
      if(!p||!v||(flags&&(flags.get(i.productId)??0)<i.quantity))throw new ConflictException('A cart item is unavailable; refresh your cart');
      const lineTotal=v.price.amountMinor*i.quantity;
      subtotal+=lineTotal;
      if(!Number.isSafeInteger(subtotal)||subtotal>MAX)throw new BadRequestException('Cart total is too large');
      lines.push({category:p.category,slug:i.slug,productId:i.productId,name:p.name,size:v.size,color:v.color,quantity:i.quantity,unitPriceMinor:v.price.amountMinor,lineTotalMinor:lineTotal});
    }
    return lines;
  }
  private subtotal(lines:PublicLine[]){return lines.reduce((sum,l)=>sum+l.lineTotalMinor,0);}
  async quote(body:unknown){
    this.enabled();const input=quoteInput(body);
    return this.db.transaction('REPEATABLE READ',async m=>{
      const lines=await this.price(m,input.items,input.locale,true),subtotalMinor=this.subtotal(lines);
      const affiliate=await resolveAffiliate(m,input.affiliateCode,subtotalMinor);
      const promo=input.promotionMode?await resolveCheckoutOffer(m,input.promotionCode,lines,subtotalMinor,undefined,n=>this.orders.quoteInTransaction(m,input.governorate,n)):null;
      const discountMinor=affiliate?.discountMinor??promo?.applied?.discountMinor??promo?.bundle?.discountMinor??0;
      const shipping=promo?.shipping??await this.orders.quoteInTransaction(m,input.governorate,subtotalMinor-discountMinor);
      if(subtotalMinor-discountMinor+shipping.shippingMinor>MAX)throw new BadRequestException('Cart total is too large');
      return {country:'EG',currency:'EGP',minorUnitExponent:2,taxInclusive:true,lines:lines.map(({category,...line})=>line),governorate:shipping.governorate,
        subtotalMinor,discountMinor,affiliateCode:affiliate?.code??null,...(input.promotionMode?{promotion:promo?publicCheckoutOffer(promo):null}:{}),shippingMinor:shipping.shippingMinor,totalMinor:subtotalMinor-discountMinor+shipping.shippingMinor};
    });
  }
  async create(authorization:unknown,body:unknown){
    this.enabled();const tokenHash=hash(bearerToken(authorization)),input=orderInput(body),requestHash=hash(JSON.stringify(input));
    return this.db.transaction('READ COMMITTED',async m=>{
      // The session lock serializes retries and makes the order and guest credential atomic.
      const [session]=await m.query('SELECT *,expires_at>clock_timestamp() AS live,tracking_expires_at>clock_timestamp() AS tracking_live FROM commerce_guest_checkouts WHERE token_hash=$1 FOR UPDATE',[tokenHash]);
      if(!session)throw new NotFoundException('Checkout not found');
      if(session.order_id){
        if(!session.tracking_live)throw new NotFoundException('Checkout not found');
        if(session.request_hash!==requestHash)throw new ConflictException('This checkout already has an order with different details');
        return this.tracking(m,session.order_id);
      }
      if(!session.live)throw new NotFoundException('Checkout expired; start a new session');
      if(input.paymentMethod==='prepaid'&&!this.orders.guestPaymobAvailable())throw new ServiceUnavailableException('Online payment is unavailable');
      // Serialize guest orders per normalized Egyptian phone. Protect unpaid prepaid holds and
      // automatically confirmed, unshipped COD orders from repeat anonymous reservations.
      await m.query("SELECT pg_advisory_xact_lock(hashtextextended('guest-phone:'||$1,0))",[input.customerPhone]);
      const [active]=await m.query(`SELECT 1 FROM commerce_guest_checkouts g JOIN commerce_orders o ON o.id=g.order_id
        JOIN commerce_stock_reservations r ON r.reference=o.reservation_reference WHERE o.customer_phone=$1
        AND ((o.state='awaiting_payment' AND r.status='held' AND r.expires_at>statement_timestamp())
          OR (o.state='confirmed' AND o.payment_method='cod' AND r.status='confirmed')) LIMIT 1`,[input.customerPhone]);
      if(active)throw new ConflictException('Checkout cannot be completed; contact KORA for assistance');
      // Preflight is not a reservation. The existing order service rechecks prices, shipping and
      // physical online allocation atomically. Recheck publication under listing locks after SKU locks.
      let publicLines=await this.price(m,input.items,input.locale,true);
      if(publicLines.some((l,i)=>l.unitPriceMinor!==input.items[i].expectedUnitPriceMinor))throw new ConflictException('Cart price changed; refresh the quote');
      const order=await this.orders.createInTransaction(m,{
        requestKey:session.request_key,customerName:input.customerName,customerEmail:input.customerEmail,customerPhone:input.customerPhone,
        shippingAddress:input.shippingAddress,shippingCity:input.shippingCity,shippingGovernorate:input.governorate,
        shippingMinor:input.expectedShippingMinor,shippingMode:'zone',paymentMethod:input.paymentMethod,
        items:input.items.map(i=>({productId:i.productId,quantity:i.quantity,expectedUnitPriceMinor:i.expectedUnitPriceMinor}))
      },null,async tx=>{
        const slugs=[...new Set(input.items.map(i=>i.slug))].sort();
        for(const slug of slugs){
          const [listing]=await tx.query("SELECT id FROM store_listings WHERE market_code='EG' AND slug=$1 AND state='published' FOR SHARE",[slug]);
          if(!listing)throw new ConflictException('A cart item is no longer published');
        }
        // Do not subtract the reservation we just created a second time.
        publicLines=await this.price(tx,input.items,input.locale,false);
        if(publicLines.some((l,i)=>l.unitPriceMinor!==input.items[i].expectedUnitPriceMinor))throw new ConflictException('Cart price changed; refresh the quote');
      },input.affiliateCode?{code:input.affiliateCode,expectedDiscountMinor:input.expectedDiscountMinor!}:undefined,
      input.promotionMode?{code:input.promotionCode,expectedKey:input.expectedPromotionKey!,expectedDiscountMinor:input.expectedDiscountMinor!,lines:()=>publicLines}:undefined);
      await m.query(`UPDATE commerce_guest_checkouts SET order_id=$2,request_hash=$3,public_lines=$4::jsonb,
        tracking_expires_at=clock_timestamp()+interval '90 days' WHERE request_key=$1`,[session.request_key,order.id,requestHash,JSON.stringify(publicLines.map(({category,...line})=>line))]);
      if(process.env.COMMERCE_ORDER_EMAIL_ENABLED==='true'&&input.customerEmail)await m.query('INSERT INTO commerce_guest_order_emails(order_id,locale) VALUES($1,$2) ON CONFLICT DO NOTHING',[order.id,input.locale]);
      return this.tracking(m,order.id);
    });
  }
  async payment(authorization:unknown){
    this.enabled();
    const tokenHash=hash(bearerToken(authorization));
    if(!this.orders.guestPaymobAvailable())throw new NotFoundException('Online payment is unavailable');
    const [row]=await this.db.query('SELECT order_id FROM commerce_guest_checkouts WHERE token_hash=$1 AND order_id IS NOT NULL AND tracking_expires_at>clock_timestamp()',[tokenHash]);
    if(!row)throw new NotFoundException('Checkout not found');
    return this.orders.startGuestCheckout(row.order_id);
  }
  async get(authorization:unknown){
    this.enabled();const tokenHash=hash(bearerToken(authorization));
    return this.db.transaction('REPEATABLE READ',async m=>{
      const [row]=await m.query(`SELECT g.order_id,g.token_hash=$1 AS original FROM commerce_guest_checkouts g LEFT JOIN commerce_guest_order_emails e ON e.order_id=g.order_id
        WHERE (g.token_hash=$1 OR e.recovery_hash=$1 OR EXISTS(SELECT 1 FROM commerce_guest_shipping_emails se WHERE se.order_id=g.order_id AND se.recovery_hash=$1) OR EXISTS(SELECT 1 FROM commerce_return_emails re JOIN commerce_return_cases rc ON rc.id=re.case_id WHERE rc.order_id=g.order_id AND re.recovery_hash=$1)) AND g.order_id IS NOT NULL AND g.tracking_expires_at>clock_timestamp()`,[tokenHash]);
      if(!row)throw new NotFoundException('Checkout not found');
      return this.tracking(m,row.order_id,!row.original);
    });
  }
  async tracking(m:EntityManager,id:number,readOnly=false){
    const [row]=await m.query(`SELECT 'KORA-'||lpad(o.id::text,GREATEST(7,length(o.id::text)),'0') AS "orderNumber",
      CASE WHEN o.state='awaiting_payment' AND r.status='held' AND r.expires_at<=statement_timestamp() THEN 'expired' ELSE o.state END AS status,
      o.payment_method AS "paymentMethod",o.payment_status AS "paymentStatus",o.currency,o.subtotal_minor AS "subtotalMinor",
      o.discount_minor AS "discountMinor",o.shipping_minor AS "shippingMinor",o.total_minor AS "totalMinor",o.created_at AS "createdAt",
      CASE WHEN r.status='held' THEN r.expires_at ELSE NULL END AS "reservationExpiresAt",
      e.status AS "confirmationEmailStatus",a.status AS "paymentAttemptStatus",s.status AS "shipmentStatus",s.courier,s.tracking_number AS "trackingNumber",g.public_lines AS lines,
      s.packed_at AS "packedAt",s.dispatched_at AS "dispatchedAt",s.out_for_delivery_at AS "outForDeliveryAt",s.delivered_at AS "deliveredAt",s.returned_at AS "returnedAt",
      g.tracking_expires_at AS "trackingExpiresAt",
      (SELECT COALESCE(sum(t.amount_minor),0)::int FROM commerce_payment_transactions t WHERE t.order_id=o.id AND t.kind='refund') AS "refundedMinor",
      (SELECT enabled FROM commerce_return_settings WHERE id=1) AS "returnsEnabled",
      EXISTS(SELECT 1 FROM commerce_return_cases rc WHERE rc.order_id=o.id) AS "hasReturnCases",
      CASE WHEN s.status IN ('dispatched','out_for_delivery') THEN b.estimated_delivery::text ELSE NULL END AS "estimatedDelivery",br.name_en AS "bundleNameEn",br.name_ar AS "bundleNameAr",br.sets AS "bundleSets"
      FROM commerce_guest_checkouts g JOIN commerce_orders o ON o.id=g.order_id
      JOIN commerce_stock_reservations r ON r.reference=o.reservation_reference
      LEFT JOIN commerce_bundle_redemptions br ON br.order_id=o.id LEFT JOIN commerce_guest_order_emails e ON e.order_id=o.id LEFT JOIN commerce_shipments s ON s.order_id=o.id LEFT JOIN commerce_payment_attempts a ON a.order_id=o.id LEFT JOIN commerce_shipping_bookings b ON b.order_id=o.id AND b.status='handed_off' WHERE o.id=$1`,[id]);
    if(!row)throw new NotFoundException('Checkout not found');
    // Explicit customer-facing allowlist. No contacts, address, internal notes, payments, reservations or numeric order IDs.
    return {orderNumber:row.orderNumber,status:row.status,paymentMethod:row.paymentMethod,paymentStatus:row.paymentStatus,currency:row.currency,
      minorUnitExponent:2,taxInclusive:true,subtotalMinor:row.subtotalMinor,discountMinor:row.discountMinor,shippingMinor:row.shippingMinor,totalMinor:row.totalMinor,
      ...(row.bundleSets?{bundle:{nameEn:row.bundleNameEn,nameAr:row.bundleNameAr,sets:row.bundleSets}}:{}),createdAt:row.createdAt,reservationExpiresAt:row.reservationExpiresAt,trackingExpiresAt:row.trackingExpiresAt,
      confirmationEmailStatus:row.confirmationEmailStatus??null,paymentAttemptStatus:row.paymentAttemptStatus??null,paymentStartAvailable:!readOnly&&this.orders.guestPaymobAvailable()&&row.paymentMethod==='prepaid'&&row.status==='awaiting_payment'&&row.paymentStatus==='pending'&&!row.paymentAttemptStatus,
      refundedMinor:row.refundedMinor??0,returnsAvailable:row.returnsEnabled===true||row.hasReturnCases===true,shipmentStatus:row.shipmentStatus,shipmentMilestones:{packedAt:row.packedAt??null,dispatchedAt:row.dispatchedAt??null,outForDeliveryAt:row.outForDeliveryAt??null,deliveredAt:row.deliveredAt??null,returnedAt:row.returnedAt??null},courier:row.courier,trackingNumber:row.trackingNumber,estimatedDelivery:row.estimatedDelivery??null,lines:row.lines};
  }
}

