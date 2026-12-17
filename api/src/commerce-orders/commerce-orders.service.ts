import { BadRequestException, ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import { createHash } from 'node:crypto';
import { DataSource, EntityManager } from 'typeorm';
import { CommerceReservationsService } from '../warehouse/commerce-reservations.service';

const MAX=2147483647;
const STATES=['awaiting_payment','confirmed','fulfilled','cancelled','expired'] as const;
type LineInput={productId:number;quantity:number;expectedUnitPriceMinor:number};
type CreateInput={requestKey:string;customerName:string;customerPhone:string;customerEmail?:string;shippingAddress:string;shippingCity:string;shippingGovernorate:string;shippingMinor:number;items:LineInput[]};
type Action='confirm'|'cancel'|'refund-cancel'|'fulfill';
const statusSql="CASE WHEN o.state='awaiting_payment' AND r.status='held' AND r.expires_at<=statement_timestamp() THEN 'expired' ELSE o.state END";
const listSql=`SELECT o.id, 'KORA-'||lpad(o.id::text,GREATEST(7,length(o.id::text)),'0') AS "orderNumber",
  o.customer_name AS "customerName", o.currency, o.total_minor AS "totalMinor", o.payment_status AS "paymentStatus",
  ${statusSql} AS status, o.created_at AS "createdAt", r.expires_at AS "expiresAt"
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
  return {requestKey:key,customerName:str(dto.customerName,'customer name',160),customerPhone,customerEmail,
    shippingAddress:str(dto.shippingAddress,'shipping address',500),shippingCity:str(dto.shippingCity,'city',100),
    shippingGovernorate:str(dto.shippingGovernorate,'governorate',100),shippingMinor:integer(dto.shippingMinor,'shipping amount',0),items};
}
@Injectable()
export class CommerceOrdersService {
  constructor(private readonly db:DataSource,private readonly reservations:CommerceReservationsService) {}
  private async history(m:EntityManager,id:number,action:string,userId:number){
    await m.query('INSERT INTO commerce_order_history(order_id,action,actor_id) VALUES($1,$2,$3)',[id,action,userId]);
  }
  async list(status?:string,before?:string){
    if(status&&!STATES.includes(status as typeof STATES[number]))throw new BadRequestException('Invalid order status');
    const cursor=before===undefined?null:integer(Number(before),'page cursor');
    const rows=await this.db.query(listSql+` WHERE ($1::text IS NULL OR (${statusSql})=$1) AND ($2::int IS NULL OR o.id<$2)
      ORDER BY o.id DESC LIMIT 51`,[status||null,cursor]);
    return {orders:rows.slice(0,50),nextBefore:rows.length>50?rows[49].id:null};
  }
  private async read(m:EntityManager,id:number){
    const [summary]=await m.query(listSql+' WHERE o.id=$1',[id]);
    if(!summary)throw new NotFoundException('Online order not found');
    const [detail]=await m.query(`SELECT customer_phone AS "customerPhone", customer_email AS "customerEmail",
      shipping_address AS "shippingAddress", shipping_city AS "shippingCity", shipping_governorate AS "shippingGovernorate",
      shipping_country AS "shippingCountry", subtotal_minor AS "subtotalMinor", shipping_minor AS "shippingMinor",
      payment_reference AS "paymentReference", refund_reference AS "refundReference", cancel_reason AS "cancelReason",
      reservation_reference AS "reservationReference",updated_at AS "updatedAt" FROM commerce_orders WHERE id=$1`,[id]);
    const lines=await m.query(`SELECT product_id AS "productId",article_number AS "articleNumber",product_name AS "productName",size_label AS "sizeLabel",
      color_label AS "colorLabel",quantity,unit_price_minor AS "unitPriceMinor",line_total_minor AS "lineTotalMinor",price_list_code AS "priceListCode"
      FROM commerce_order_lines WHERE order_id=$1 ORDER BY product_id`,[id]);
    const history=await m.query(`SELECT h.action,h.occurred_at AS "occurredAt",u.name AS actor FROM commerce_order_history h LEFT JOIN users u ON u.id=h.actor_id
      WHERE h.order_id=$1 ORDER BY h.id`,[id]);
    const locations=await m.query(`SELECT l.product_id AS "productId",w.name AS "warehouseName",loc.code AS "locationCode",l.quantity
      FROM commerce_stock_reservation_lines l JOIN warehouse_locations loc ON loc.id=l.location_id
      JOIN warehouse_sites w ON w.id=loc.warehouse_id WHERE l.reference=$1 ORDER BY l.product_id,l.location_id`,[detail.reservationReference]);
    return {...summary,...detail,lines,history,locations};
  }
  get(id:number){integer(id,'order ID');return this.db.transaction('REPEATABLE READ',m=>this.read(m,id));}
  async create(dto:CreateInput,userId:number){
    const input=parse(dto),hash=createHash('sha256').update(JSON.stringify(input)).digest('hex');
    return this.db.transaction('READ COMMITTED',async m=>{
      await m.query("SELECT pg_advisory_xact_lock(hashtextextended('commerce-order:'||$1,0))",[input.requestKey]);
      const [old]=await m.query('SELECT id,request_hash FROM commerce_orders WHERE request_key=$1',[input.requestKey]);
      if(old){if(old.request_hash!==hash)throw new ConflictException('Order request key already used for different details');return this.read(m,old.id);}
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
      const [order]=await m.query(`INSERT INTO commerce_orders(request_key,request_hash,reservation_reference,customer_name,customer_phone,customer_email,
        shipping_address,shipping_city,shipping_governorate,subtotal_minor,shipping_minor,total_minor,created_by_id)
        VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13) RETURNING id`,[input.requestKey,hash,reference,input.customerName,input.customerPhone,input.customerEmail,
        input.shippingAddress,input.shippingCity,input.shippingGovernorate,subtotal,input.shippingMinor,subtotal+input.shippingMinor,userId]);
      for(const p of priced)await m.query(`INSERT INTO commerce_order_lines(order_id,product_id,article_number,product_name,size_label,color_label,quantity,unit_price_minor,line_total_minor,price_list_code)
        VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,'EG-RETAIL-EGP')`,[order.id,p.item.productId,p.article,p.name,p.size,p.color,p.item.quantity,p.amount,p.total]);
      await this.history(m,order.id,'created',userId);
      return this.read(m,order.id);
    });
  }
  async transition(id:number,action:Action,body:unknown,userId:number){
    integer(id,'order ID');
    const input=(body??{}) as {reference?:unknown;amountMinor?:unknown;reason?:unknown};
    const ref=action==='confirm'||action==='refund-cancel'?str(input.reference,'external payment/refund reference',160):null;
    const amount=ref?integer(input.amountMinor,'verified payment/refund amount'):null;
    const reason=action==='cancel'||action==='refund-cancel'?str(input.reason,'cancellation reason',500):null;
    try{return await this.db.transaction('READ COMMITTED',async m=>{
      const [o]=await m.query('SELECT * FROM commerce_orders WHERE id=$1 FOR UPDATE',[id]);
      if(!o)throw new NotFoundException('Online order not found');
      if(ref&&amount!==o.total_minor)throw new ConflictException('Verified amount must equal the order total');
      if(action==='confirm'){
        if(o.payment_status==='paid'&&o.payment_reference===ref)return this.read(m,id);
        if(o.state!=='awaiting_payment'||o.payment_status!=='pending')throw new ConflictException('Order cannot be confirmed');
        await this.reservations.transitionInTransaction(m,o.reservation_reference,'confirm',userId,true);
        await m.query("UPDATE commerce_orders SET state='confirmed',payment_status='paid',payment_reference=$2,updated_at=clock_timestamp() WHERE id=$1",[id,ref]);
        await this.history(m,id,'payment_recorded',userId);
      }else if(action==='fulfill'){
        if(o.state==='fulfilled')return this.read(m,id);
        if(o.state!=='confirmed'||o.payment_status!=='paid')throw new ConflictException('Only a confirmed paid order can be fulfilled');
        await this.reservations.transitionInTransaction(m,o.reservation_reference,'fulfill',userId,true);
        await m.query("UPDATE commerce_orders SET state='fulfilled',updated_at=clock_timestamp() WHERE id=$1",[id]);
        await this.history(m,id,'fulfilled',userId);
      }else{
        if(o.state==='cancelled'){
          if(o.cancel_reason!==reason||o.refund_reference!==ref)throw new ConflictException('Order already cancelled with different details');
          return this.read(m,id);
        }
        if(action==='cancel'&&(o.state!=='awaiting_payment'||o.payment_status!=='pending'))throw new ConflictException('Paid orders require recorded refund before cancellation');
        if(action==='refund-cancel'&&(o.state!=='confirmed'||o.payment_status!=='paid'))throw new ConflictException('Only an unfulfilled paid order can be refund-cancelled');
        await this.reservations.transitionInTransaction(m,o.reservation_reference,'cancel',userId,true);
        await m.query("UPDATE commerce_orders SET state='cancelled',payment_status=$2,refund_reference=$3,cancel_reason=$4,updated_at=clock_timestamp() WHERE id=$1",
          [id,action==='refund-cancel'?'refunded':'pending',ref,reason]);
        await this.history(m,id,action==='refund-cancel'?'refund_recorded':'cancelled',userId);
      }
      return this.read(m,id);
    });}catch(e){if((e as {code?:string})?.code==='23505')throw new ConflictException('External payment or refund reference already recorded');throw e;}
  }
}
