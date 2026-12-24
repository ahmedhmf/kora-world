import {BadRequestException,ConflictException,Injectable,NotFoundException} from '@nestjs/common';
import {randomUUID} from 'node:crypto';
import {DataSource,EntityManager} from 'typeorm';
import {fields,shippingAdapter,shippingCode,shippingDate,shippingInteger,shippingText} from './shipping-provider';

const providerSql='SELECT code,name,mode,active,revision FROM commerce_shipping_providers';
const bookingSql=`SELECT id,order_id AS "orderId",provider_code AS "providerCode",provider_name AS "providerName",mode,tracking_number AS "trackingNumber",
 booking_reference AS "bookingReference",status,estimated_delivery::text AS "estimatedDelivery",pickup_status AS "pickupStatus",pickup_date::text AS "pickupDate",
 pickup_reference AS "pickupReference",cancel_reference AS "cancelReference",actual_cost_minor AS "actualCostMinor",cost_reference AS "costReference",
 revision,created_at AS "createdAt",updated_at AS "updatedAt" FROM commerce_shipping_bookings`;
export async function activeBooking(m:Pick<EntityManager,'query'>,orderId:number,lock=false){
 const [row]=await m.query('SELECT *,estimated_delivery::text AS estimated_delivery FROM commerce_shipping_bookings WHERE order_id=$1 AND status<>\'cancelled\''+(lock?' FOR UPDATE':''),[orderId]);
 return row;
}
export async function bookingEvent(m:Pick<EntityManager,'query'>,id:string,action:string,actor:number){
 await m.query('INSERT INTO commerce_shipping_booking_events(booking_id,action,actor_id) VALUES($1,$2,$3)',[id,action,actor]);
}
@Injectable()
export class ShippingOperationsService{
 constructor(private readonly db:DataSource){}
 providers(){return this.db.query(providerSql+' ORDER BY active DESC,name,code');}
 async saveProvider(raw:unknown,actor:number){
  const b=fields(raw,['code','name','mode','active','revision']);
  const code=shippingCode(b.code),name=shippingText(b.name,'provider name',100),revision=shippingInteger(b.revision,'revision');
  if(typeof b.active!=='boolean'||(b.mode!=='internal'&&b.mode!=='external_manual'))throw new BadRequestException('Invalid provider settings');
  try{await this.db.transaction(async m=>{
   await m.query("SELECT pg_advisory_xact_lock(hashtextextended('shipping-provider:'||$1,0))",[code]);
   const [old]=await m.query('SELECT * FROM commerce_shipping_providers WHERE code=$1 FOR UPDATE',[code]);
   if((old?.revision??0)!==revision)throw new ConflictException('Provider changed; refresh');
   if(old&&old.mode!==b.mode)throw new ConflictException('Provider mode is immutable; create a new provider code');
   if(code==='kora-direct'&&b.mode!=='internal')throw new BadRequestException('KORA direct is an internal provider');
   if(old)await m.query('UPDATE commerce_shipping_providers SET name=$2,active=$3,revision=revision+1,updated_by_id=$4,updated_at=clock_timestamp() WHERE code=$1',[code,name,b.active,actor]);
   else await m.query('INSERT INTO commerce_shipping_providers(code,name,mode,active,updated_by_id) VALUES($1,$2,$3,$4,$5)',[code,name,b.mode,b.active,actor]);
  });}catch(e){if((e as {code?:string})?.code==='23505')throw new ConflictException('Provider code or name already exists');throw e;}
  return this.providers();
 }
 async bookings(orderId:number){
  shippingInteger(orderId,'order',1);
  return this.db.query(bookingSql+' WHERE order_id=$1 ORDER BY created_at DESC,id',[orderId]);
 }
 private async lockOrder(m:EntityManager,id:number){
  const [order]=await m.query('SELECT id,state FROM commerce_orders WHERE id=$1 FOR UPDATE',[id]);
  if(!order)throw new NotFoundException('Online order not found');
  const [shipment]=await m.query('SELECT status FROM commerce_shipments WHERE order_id=$1 FOR UPDATE',[id]);
  return {order,shipment};
 }
 async book(orderId:number,raw:unknown,actor:number){
  shippingInteger(orderId,'order',1);
  const b=fields(raw,['providerCode','trackingNumber','bookingReference','estimatedDelivery','verified']);
  const code=shippingCode(b.providerCode),eta=shippingDate(b.estimatedDelivery);
  try{return await this.db.transaction('READ COMMITTED',async m=>{
   const {order,shipment}=await this.lockOrder(m,orderId);
   if(order.state!=='confirmed'||shipment?.status!=='packed')throw new ConflictException('Pack a confirmed order before booking');
   const [attempt]=await m.query('SELECT status FROM commerce_payment_attempts WHERE order_id=$1',[orderId]);
   if(attempt?.status==='review')throw new ConflictException('Gateway payment requires manual reconciliation before shipping');
   const [provider]=await m.query('SELECT * FROM commerce_shipping_providers WHERE code=$1 FOR SHARE',[code]);
   if(!provider?.active)throw new ConflictException('Select an active shipping provider');
   const existing=await activeBooking(m,orderId,true);
   if(existing){
    // Identical retries are safe; never silently replace a recorded external booking.
    if(existing.provider_code===code&&existing.mode==='internal'&&!b.trackingNumber&&!b.bookingReference&&existing.estimated_delivery===eta)return this.bookingsIn(m,orderId);
    if(existing.provider_code===code&&existing.mode==='external_manual'&&b.verified===true&&existing.tracking_number===b.trackingNumber&&existing.booking_reference===b.bookingReference&&existing.estimated_delivery===eta)return this.bookingsIn(m,orderId);
    throw new ConflictException('An active booking already exists; cancel it before replacing');
   }
   const id=randomUUID(),prepared=shippingAdapter(provider.mode).prepare(orderId,id,b);
   // Do not reuse a tracking reference from a past dispatch, including legacy shipments.
   const [legacy]=await m.query('SELECT order_id FROM commerce_shipments WHERE lower(courier)=lower($1) AND lower(tracking_number)=lower($2)',[provider.name,prepared.trackingNumber]);
   if(legacy)throw new ConflictException('Tracking number already used');
   await m.query(`INSERT INTO commerce_shipping_bookings(id,order_id,provider_code,provider_name,mode,tracking_number,booking_reference,estimated_delivery,actor_id)
     VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9)`,[id,orderId,code,provider.name,provider.mode,prepared.trackingNumber,prepared.bookingReference,eta,actor]);
   await bookingEvent(m,id,'booked',actor);
   return this.bookingsIn(m,orderId);
  });}catch(e){if((e as {code?:string})?.code==='23505')throw new ConflictException('Booking or tracking number already recorded');throw e;}
 }
 private bookingsIn(m:EntityManager,orderId:number){return m.query(bookingSql+' WHERE order_id=$1 ORDER BY created_at DESC,id',[orderId]);}
 async update(orderId:number,id:string,raw:unknown,actor:number,admin:boolean){
  shippingInteger(orderId,'order',1);
  if(!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(id))throw new BadRequestException('Invalid booking ID');
  const b=fields(raw,['action','revision','reference','date','pickupStatus','amountMinor','verified']);
  const revision=shippingInteger(b.revision,'revision',1);
  if(b.verified!==true)throw new BadRequestException('Verify the shipping update before recording');
  return this.db.transaction('READ COMMITTED',async m=>{
   const {order,shipment}=await this.lockOrder(m,orderId);
   const [row]=await m.query('SELECT * FROM commerce_shipping_bookings WHERE order_id=$1 AND id=$2 FOR UPDATE',[orderId,id]);
   if(!row)throw new NotFoundException('Shipping booking not found');
   if(row.revision!==revision)throw new ConflictException('Booking changed; refresh');
   if(row.status==='cancelled')throw new ConflictException('Booking cancelled');
   if(b.action==='cancel'){
    if(row.status!=='booked'||order.state!=='confirmed'||shipment?.status!=='packed')throw new ConflictException('Only a booking not handed off can be cancelled');
    const reference=shippingText(b.reference,'cancellation confirmation',160);
    await m.query("UPDATE commerce_shipping_bookings SET status='cancelled',cancel_reference=$2,revision=revision+1,updated_at=clock_timestamp() WHERE id=$1",[id,reference]);
   }else if(b.action==='pickup'){
    if(row.status!=='booked'||shipment?.status!=='packed')throw new ConflictException('Pickup only before handoff');
    const state=b.pickupStatus,date=shippingDate(b.date),reference=shippingText(b.reference,'pickup reference',160);
    if((state!=='requested'&&state!=='scheduled')||(state==='scheduled')!==!!date)throw new BadRequestException('Select requested or scheduled with date');
    if(row.pickup_status==='scheduled'&&state==='requested')throw new ConflictException('Do not revert a scheduled pickup to requested');
    await m.query('UPDATE commerce_shipping_bookings SET pickup_status=$2,pickup_date=$3,pickup_reference=$4,revision=revision+1,updated_at=clock_timestamp() WHERE id=$1',[id,state,date,reference]);
   }else if(b.action==='eta'){
    if(!['packed','dispatched','out_for_delivery'].includes(shipment?.status))throw new ConflictException('Delivery estimate no longer applicable');
    await m.query('UPDATE commerce_shipping_bookings SET estimated_delivery=$2,revision=revision+1,updated_at=clock_timestamp() WHERE id=$1',[id,shippingDate(b.date)]);
   }else if(b.action==='cost'){
    if(!admin)throw new BadRequestException('Only administrators can record verified shipping cost');
    if(row.status!=='handed_off')throw new ConflictException('Record actual shipping cost after handoff');
    if(row.actual_cost_minor!==null)throw new ConflictException('Verified shipping cost already recorded');
    const amount=shippingInteger(b.amountMinor,'shipping cost'),reference=shippingText(b.reference,'invoice or statement reference',160);
    await m.query('UPDATE commerce_shipping_bookings SET actual_cost_minor=$2,cost_reference=$3,revision=revision+1,updated_at=clock_timestamp() WHERE id=$1',[id,amount,reference]);
   }else throw new BadRequestException('Unsupported shipping update');
   await bookingEvent(m,id,b.action as string,actor);
   return this.bookingsIn(m,orderId);
  });
 }
}
