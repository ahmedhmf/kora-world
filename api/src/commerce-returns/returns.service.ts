import {BadRequestException,ConflictException,ForbiddenException,Injectable,NotFoundException} from '@nestjs/common';
import {DataSource,EntityManager} from 'typeorm';
import {createHash,randomUUID} from 'node:crypto';
import sharp from 'sharp';
import {bearerToken} from '../storefront/guest-checkout-policy';
import {object,integer,note,uuid,requestInput,inspectionInput,validateInspection,refundMerchandise} from './return-policy';
import {returnEvent} from './return-notification';
const hash=(v:string)=>createHash('sha256').update(v).digest('hex');
export async function assertNoReturnCase(m:EntityManager,id:number){
 const [row]=await m.query("SELECT 1 FROM commerce_return_cases WHERE order_id=$1 AND status<>'rejected' LIMIT 1",[id]);
 if(row)throw new ConflictException('Manage this order through Returns & Exchanges to avoid duplicate stock or refunds');
}
const summarySql=`SELECT r.id,r.order_id AS "orderId",'KORA-'||lpad(r.order_id::text,GREATEST(7,length(r.order_id::text)),'0') AS "orderNumber",r.kind,r.reason,r.status,r.revision,r.created_at AS "createdAt",r.updated_at AS "updatedAt" FROM commerce_return_cases r`;
@Injectable()
export class ReturnsService{
 constructor(private readonly db:DataSource){}
 async settings(){const [r]=await this.db.query('SELECT enabled,request_days AS "requestDays",revision FROM commerce_return_settings WHERE id=1');return r;}
 async configure(raw:unknown){
  const b=object(raw,['enabled','requestDays','revision']);if(typeof b.enabled!=='boolean')throw new BadRequestException('Invalid availability');
  const days=b.requestDays===null?null:integer(b.requestDays,'request days',1,90),revision=integer(b.revision,'revision',1);
  const rows=await this.db.query('UPDATE commerce_return_settings SET enabled=$1,request_days=$2,revision=revision+1 WHERE id=1 AND revision=$3 RETURNING id',[b.enabled,days,revision]);
  if(!(Array.isArray(rows[0])?rows[0].length:rows[0]?.id))throw new ConflictException('Settings changed; refresh');
  return this.settings();
 }
 private async guest(m:Pick<EntityManager,'query'>,authorization:unknown){
  if(process.env.COMMERCE_STOREFRONT_ENABLED!=='true'||process.env.COMMERCE_CHECKOUT_ENABLED!=='true')throw new NotFoundException('Order unavailable');
  const token=hash(bearerToken(authorization));
  const [g]=await m.query(`SELECT g.order_id FROM commerce_guest_checkouts g LEFT JOIN commerce_guest_order_emails e ON e.order_id=g.order_id
   WHERE g.order_id IS NOT NULL AND g.tracking_expires_at>clock_timestamp() AND (g.token_hash=$1 OR e.recovery_hash=$1 OR EXISTS(SELECT 1 FROM commerce_guest_shipping_emails s WHERE s.order_id=g.order_id AND s.recovery_hash=$1) OR EXISTS(SELECT 1 FROM commerce_return_emails re JOIN commerce_return_cases r ON r.id=re.case_id WHERE r.order_id=g.order_id AND re.recovery_hash=$1))`,[token]);
  if(!g)throw new NotFoundException('Order unavailable');return g.order_id as number;
 }
 private async order(m:EntityManager,id:number){
  const [o]=await m.query('SELECT * FROM commerce_orders WHERE id=$1 FOR UPDATE',[id]);if(!o)throw new NotFoundException('Order unavailable');
  const [s]=await m.query('SELECT * FROM commerce_shipments WHERE order_id=$1 FOR UPDATE',[id]);return {o,s};
 }
 private async available(m:Pick<EntityManager,'query'>,id:number){
  return m.query(`SELECT l.product_id AS "productId",l.product_name AS name,l.size_label AS size,l.color_label AS color,
   (l.quantity-COALESCE((SELECT sum(x.quantity)::int FROM commerce_return_lines x JOIN commerce_return_cases r ON r.id=x.case_id WHERE x.order_id=l.order_id AND x.product_id=l.product_id AND r.status<>'rejected'),0))::int AS quantity
   FROM commerce_order_lines l WHERE l.order_id=$1 ORDER BY l.product_id`,[id]);
 }
 async guestStatus(authorization:unknown){
  return this.db.transaction('REPEATABLE READ',async m=>this.statusForOrder(m,await this.guest(m,authorization)));
 }
 async statusForOrder(m:EntityManager,id:number){
   const [s]=await m.query(`SELECT sh.status,st.enabled,st.request_days AS "requestDays",(st.request_days IS NULL OR sh.delivered_at+st.request_days*interval '1 day'>=clock_timestamp()) AS within_window FROM commerce_return_settings st LEFT JOIN commerce_shipments sh ON sh.order_id=$1 WHERE st.id=1`,[id]);
   const rows=await m.query(`SELECT r.id,r.kind,r.reason,r.status,r.customer_message AS "message",r.created_at AS "createdAt",r.merchandise_minor AS "merchandiseMinor",r.shipping_refund_minor AS "shippingRefundMinor",
     COALESCE(t.amount_minor,0) AS "refundedMinor",(SELECT count(*)::int FROM commerce_return_photos p WHERE p.case_id=r.id) AS "photoCount",
     (SELECT jsonb_agg(jsonb_build_object('productId',x.product_id,'quantity',x.quantity) ORDER BY x.product_id) FROM commerce_return_lines x WHERE x.case_id=r.id) AS items
     FROM commerce_return_cases r LEFT JOIN commerce_payment_transactions t ON t.return_case_id=r.id WHERE r.order_id=$1 ORDER BY r.created_at DESC`,[id]);
   const items=await this.available(m,id);
   return {available:s?.enabled===true&&s.status==='delivered'&&s.within_window===true&&items.some((i:{quantity:number})=>i.quantity>0),requestDays:s?.requestDays??null,items:items.filter((i:{quantity:number})=>i.quantity>0),cases:rows};
 }
 async createGuest(auth:unknown,raw:unknown){return this.create(await this.guest(this.db,auth),raw,null,true);}
 async create(id:number,raw:unknown,actor:number|null,customer=false){
  integer(id,'order',1);const b=requestInput(raw),digest=hash(JSON.stringify(b));
  const caseId=await this.db.transaction('READ COMMITTED',async m=>{
   const {o,s}=await this.order(m,id);
   const [existing]=await m.query('SELECT id,request_hash FROM commerce_return_cases WHERE order_id=$1 AND request_key=$2',[id,b.requestKey]);
   if(existing){if(existing.request_hash!==digest)throw new ConflictException('Request key already used with different details');return existing.id as string;}
   if(o.state!=='fulfilled'||s?.status!=='delivered')throw new ConflictException('Only delivered orders can use return cases');
   if(customer){const [setting]=await m.query("SELECT enabled,(request_days IS NULL OR $1::timestamptz+request_days*interval '1 day'>=clock_timestamp()) AS within_window FROM commerce_return_settings WHERE id=1",[s.delivered_at]);if(!setting?.enabled||!setting.within_window)throw new ConflictException('Online requests unavailable; contact KORA support');}
   const available=await this.available(m,id);
   if(b.items.some(i=>i.quantity>(available.find((x:any)=>x.productId===i.productId)?.quantity??0)))throw new ConflictException('Requested quantities exceed available return quantities');
   const cid=randomUUID();
   await m.query('INSERT INTO commerce_return_cases(id,order_id,request_key,request_hash,kind,reason,customer_note,locale) VALUES($1,$2,$3,$4,$5,$6,$7,$8)',[cid,id,b.requestKey,digest,b.kind,b.reason,b.note,b.locale]);
   for(const i of b.items)await m.query('INSERT INTO commerce_return_lines(case_id,order_id,product_id,quantity) VALUES($1,$2,$3,$4)',[cid,id,i.productId,i.quantity]);
   await returnEvent(m,cid,'requested',actor);return cid;
  });
  return {id:caseId};
 }
 async list(status?:string,orderId?:number){
  if(orderId!==undefined)integer(orderId,'order',1);
  if(status&&!['requested','approved','rejected','inspected','completed'].includes(status))throw new BadRequestException('Invalid return status');
  return this.db.query(summarySql+' WHERE ($1::text IS NULL OR r.status=$1) AND ($2::int IS NULL OR r.order_id=$2) ORDER BY r.created_at DESC LIMIT 100',[status||null,orderId??null]);
 }
 async dispositions(){return this.db.query(`SELECT x.product_id AS "productId",p.name,COALESCE(sum(x.saleable),0)::text AS saleable,COALESCE(sum(x.damaged),0)::text AS damaged,COALESCE(sum(x.discarded),0)::text AS discarded FROM commerce_return_lines x JOIN products p ON p.id=x.product_id WHERE x.saleable IS NOT NULL GROUP BY x.product_id,p.name ORDER BY p.name,x.product_id`);}
 async detail(id:string){
  uuid(id);
  const [r]=await this.db.query(summarySql.replace(' FROM commerce_return_cases r',`,r.customer_note AS "customerNote",r.staff_note AS "staffNote",r.customer_message AS "message",r.merchandise_minor AS "merchandiseMinor",r.shipping_refund_minor AS "shippingRefundMinor",r.replacement_order_id AS "replacementOrderId",o.total_minor AS "orderTotalMinor",o.shipping_minor AS "orderShippingMinor",o.payment_status AS "paymentStatus",o.customer_name AS "customerName",COALESCE(t.amount_minor,0) AS "refundedMinor",COALESCE(t.external_reference,r.resolution_reference) AS "refundReference" FROM commerce_return_cases r JOIN commerce_orders o ON o.id=r.order_id LEFT JOIN commerce_payment_transactions t ON t.return_case_id=r.id`)+' WHERE r.id=$1',[id]);
  if(!r)throw new NotFoundException('Return not found');
  const lines=await this.db.query(`SELECT x.product_id AS "productId",l.product_name AS name,l.size_label AS size,l.color_label AS color,x.quantity,x.saleable,x.damaged,x.discarded FROM commerce_return_lines x JOIN commerce_order_lines l ON l.order_id=x.order_id AND l.product_id=x.product_id WHERE x.case_id=$1 ORDER BY x.product_id`,[id]);
  const photos=await this.db.query('SELECT id,created_at AS "createdAt" FROM commerce_return_photos WHERE case_id=$1 ORDER BY created_at',[id]);
  const events=await this.db.query('SELECT e.action,e.occurred_at AS "occurredAt",u.name AS actor,e.staff_note AS "staffNote",e.customer_message AS "message" FROM commerce_return_events e LEFT JOIN users u ON u.id=e.actor_id WHERE e.case_id=$1 ORDER BY e.id',[id]);
  const emails=await this.db.query('SELECT event,status,attempts FROM commerce_return_emails WHERE case_id=$1 ORDER BY updated_at',[id]);
  const [money]=await this.db.query(`SELECT COALESCE(sum(shipping_refund_minor),0)::int AS "shippingAlreadyRefunded" FROM commerce_return_cases WHERE order_id=$1 AND status='completed'`,[r.orderId]);
  return {...r,lines,photos,events,emails,...money};
 }
 async update(id:string,raw:unknown,actor:number,admin:boolean){
  uuid(id);const b=object(raw,['action','revision','staffNote','message','items','verified','shippingRefundMinor','amountMinor','reference','replacementOrderId']);
  const revision=integer(b.revision,'revision',1);
  if(b.verified!==true)throw new BadRequestException('Explicit verification required');
  const staffNote=note(b.staffNote??'','staff note',500,true),message=note(b.message??'','customer message');
  try{await this.db.transaction('READ COMMITTED',async m=>{
   const [ref]=await m.query('SELECT order_id FROM commerce_return_cases WHERE id=$1',[id]);if(!ref)throw new NotFoundException('Return not found');
   const {o,s}=await this.order(m,ref.order_id);
   const [r]=await m.query('SELECT * FROM commerce_return_cases WHERE id=$1 FOR UPDATE',[id]);
   if(r.revision!==revision)throw new ConflictException('Return changed; refresh');
   const lines=await m.query('SELECT * FROM commerce_return_lines WHERE case_id=$1 ORDER BY product_id',[id]);
   let next:string;
   if(b.action==='approve'||b.action==='reject'){
    if(r.status!=='requested'&&(b.action!=='reject'||r.status!=='approved'))throw new ConflictException('Only an uninspected request can be decided');
    next=b.action==='approve'?'approved':'rejected';
   }else if(b.action==='inspect'){
    if(r.status!=='approved'||o.state!=='fulfilled'||s?.status!=='delivered')throw new ConflictException('Approve a delivered return before inspection');
    const inspected=inspectionInput(b.items);validateInspection(inspected,lines);
    const allLines=await m.query('SELECT * FROM commerce_order_lines WHERE order_id=$1 ORDER BY product_id',[o.id]);
    const prior=await m.query(`SELECT x.product_id,sum(x.quantity)::int AS quantity FROM commerce_return_lines x JOIN commerce_return_cases c ON c.id=x.case_id WHERE x.order_id=$1 AND c.status IN ('inspected','completed') GROUP BY x.product_id`,[o.id]);
    const previous=new Map<number,number>(prior.map((l:any)=>[l.product_id,l.quantity])),selected=new Map<number,number>(lines.map((l:any)=>[l.product_id,l.quantity]));
    const cap=refundMerchandise(allLines,o.discount_minor,previous,selected);
    for(const i of inspected.sort((a,b)=>a.productId-b.productId)){
     let remaining=i.saleable;
     if(remaining){
      const locations=await m.query(`SELECT rl.location_id,l.warehouse_id,rl.quantity-COALESCE((SELECT sum(rs.quantity)::int FROM commerce_return_restock rs JOIN commerce_return_cases rc ON rc.id=rs.case_id WHERE rc.order_id=$2 AND rs.product_id=rl.product_id AND rs.location_id=rl.location_id),0) AS remaining
       FROM commerce_stock_reservation_lines rl JOIN warehouse_locations l ON l.id=rl.location_id JOIN warehouse_sites w ON w.id=l.warehouse_id JOIN products p ON p.id=rl.product_id
       WHERE rl.reference=$1 AND rl.product_id=$3 AND l.is_active AND w.is_active AND p.is_active ORDER BY rl.location_id FOR SHARE OF l,w,p`,[o.reservation_reference,o.id,i.productId]);
      for(const loc of locations){const n=Math.min(remaining,Math.max(0,loc.remaining));if(!n)continue;
       await m.query('INSERT INTO warehouse_stock(location_id,product_id,quantity) VALUES($1,$2,0) ON CONFLICT DO NOTHING',[loc.location_id,i.productId]);
       await m.query('UPDATE warehouse_stock SET quantity=quantity+$3 WHERE location_id=$1 AND product_id=$2',[loc.location_id,i.productId,n]);
       await m.query("INSERT INTO warehouse_movements(warehouse_id,location_id,product_id,quantity_change,movement_type,reference,notes,performed_by_id) VALUES($1,$2,$3,$4,'return',$5,'Inspected e-commerce return', $6)",[loc.warehouse_id,loc.location_id,i.productId,n,'RETURN-'+id,actor]);
       await m.query('INSERT INTO commerce_return_restock(case_id,product_id,location_id,quantity) VALUES($1,$2,$3,$4)',[id,i.productId,loc.location_id,n]);remaining-=n;if(!remaining)break;
      }
      if(remaining)throw new ConflictException('Original active stock location unavailable; review warehouse before inspection');
     }
     await m.query('UPDATE commerce_return_lines SET saleable=$3,damaged=$4,discarded=$5 WHERE case_id=$1 AND product_id=$2',[id,i.productId,i.saleable,i.damaged,i.discarded]);
    }
    await m.query('UPDATE commerce_return_cases SET merchandise_minor=$2 WHERE id=$1',[id,cap]);
    if(allLines.every((l:any)=>(previous.get(l.product_id)??0)+(selected.get(l.product_id)??0)===l.quantity)){
     const [damage]=await m.query('SELECT COALESCE(sum(damaged+discarded),0)::int AS total FROM commerce_return_lines WHERE order_id=$1 AND saleable IS NOT NULL',[o.id]);
     await m.query("UPDATE commerce_shipments SET status='returned',returned_at=clock_timestamp(),restocked=$2,return_note='All order units inspected through returns',updated_at=clock_timestamp() WHERE order_id=$1",[o.id,damage.total===0]);
     await m.query("INSERT INTO commerce_order_history(order_id,action,actor_id) VALUES($1,'returned',$2)",[o.id,actor]);
    }
    next='inspected';
   }else if(b.action==='complete'){
    if(!admin)throw new ForbiddenException('Only administrators record refunds');
    if(r.status!=='inspected')throw new ConflictException('Inspect the returned items before closing');
    const amount=integer(b.amountMinor,'verified refund'),shipping=integer(b.shippingRefundMinor,'shipping refund'),reference=note(b.reference,'verified external reference',160,true);
    const [paid]=await m.query("SELECT amount_minor FROM commerce_payment_transactions WHERE order_id=$1 AND kind='capture'",[o.id]);
    const [totals]=await m.query("SELECT COALESCE(sum(amount_minor),0)::int AS refunded FROM commerce_payment_transactions WHERE order_id=$1 AND kind='refund'",[o.id]);
    const [ship]=await m.query("SELECT COALESCE(sum(shipping_refund_minor),0)::int AS refunded FROM commerce_return_cases WHERE order_id=$1 AND status='completed'",[o.id]);
    if(shipping+ship.refunded>o.shipping_minor)throw new ConflictException('Shipping refund exceeds original shipping charge');
    if(paid){if(amount!==r.merchandise_minor+shipping||amount+totals.refunded>paid.amount_minor)throw new ConflictException('Refund must equal inspected merchandise plus selected shipping, within collected amount');}
    else if(amount!==0||shipping!==0)throw new ConflictException('No verified payment collected; refund must be zero');
    let replacement:number|null=null;
    if(r.kind==='exchange'){
     replacement=integer(b.replacementOrderId,'replacement order',o.id+1);
     const [rep]=await m.query("SELECT id,state,customer_phone FROM commerce_orders WHERE id=$1 FOR SHARE",[replacement]);
     if(!rep||rep.customer_phone!==o.customer_phone||!['confirmed','fulfilled'].includes(rep.state))throw new ConflictException('Link a later confirmed replacement order for the same customer');
     const [q]=await m.query('SELECT sum(quantity)::int AS quantity FROM commerce_order_lines WHERE order_id=$1',[replacement]);
     if(q.quantity!==lines.reduce((a:number,l:any)=>a+l.quantity,0))throw new ConflictException('Replacement quantity must match returned quantity');
    }else if(b.replacementOrderId!==undefined&&b.replacementOrderId!==null)throw new BadRequestException('Replacement only for exchanges');
    if(amount){
     await m.query("INSERT INTO commerce_payment_transactions(order_id,kind,provider,external_reference,amount_minor,currency,source,actor_id,return_case_id) VALUES($1,'refund','manual',$2,$3,'EGP','staff',$4,$5)",[o.id,reference,amount,actor,id]);
     await m.query("INSERT INTO commerce_order_history(order_id,action,actor_id) VALUES($1,'return_refund_recorded',$2)",[o.id,actor]);
     if(amount+totals.refunded===paid.amount_minor)await m.query("UPDATE commerce_orders SET payment_status='refunded',refund_reference=$2,updated_at=clock_timestamp() WHERE id=$1",[o.id,reference]);
    }
    await m.query('UPDATE commerce_return_cases SET shipping_refund_minor=$2,replacement_order_id=$3 WHERE id=$1',[id,shipping,replacement]);
    // Preserve the independently verified refund/no-collection reference.
    next='completed';await m.query('UPDATE commerce_return_cases SET resolution_reference=$2 WHERE id=$1',[id,reference]);
   }else throw new BadRequestException('Invalid return action');
   await m.query('UPDATE commerce_return_cases SET status=$2,revision=revision+1,staff_note=$3,customer_message=$4,updated_at=clock_timestamp() WHERE id=$1',[id,next,staffNote,message||null]);
   await returnEvent(m,id,next,actor,staffNote,message||null);
  });}catch(e){if((e as {code?:string})?.code==='23505')throw new ConflictException('Refund reference or replacement order already used');throw e;}
  return this.detail(id);
 }
 async upload(auth:unknown,id:string,file:{buffer:Buffer;size:number;mimetype:string}|undefined){
  return this.uploadForOrder(await this.guest(this.db,auth),id,file);
 }
 async uploadForOrder(orderId:number,id:string,file:{buffer:Buffer;size:number;mimetype:string}|undefined){
  uuid(id);
  if(!file||!Buffer.isBuffer(file.buffer)||file.size!==file.buffer.length||file.size<1||file.size>3*1024*1024||!['image/jpeg','image/png','image/webp'].includes(file.mimetype))throw new BadRequestException('Use JPEG, PNG or WebP up to 3 MB');
  const [eligible]=await this.db.query("SELECT id FROM commerce_return_cases WHERE id=$1 AND order_id=$2 AND status='requested'",[id,orderId]);if(!eligible)throw new NotFoundException('Return unavailable');
  let data:Buffer;try{const source=sharp(file.buffer,{limitInputPixels:12_000_000,failOn:'warning'});const meta=await source.metadata();if(!['jpeg','png','webp'].includes(meta.format??'')||(meta.pages??1)!==1||file.mimetype!=='image/'+(meta.format==='jpeg'?'jpeg':meta.format))throw Error();data=await source.rotate().resize({width:1200,height:1200,fit:'inside',withoutEnlargement:true}).webp({quality:72}).toBuffer();if(data.length>1048576)throw Error();}catch{throw new BadRequestException('Invalid image');}
  return this.db.transaction(async m=>{
   const [r]=await m.query("SELECT id FROM commerce_return_cases WHERE id=$1 AND order_id=$2 AND status='requested' FOR UPDATE",[id,orderId]);if(!r)throw new ConflictException('Return already reviewed');
   const [count]=await m.query('SELECT count(*)::int AS total FROM commerce_return_photos WHERE case_id=$1',[id]);if(count.total>=2)throw new ConflictException('Maximum two photos per return');
   const photoId=randomUUID();await m.query('INSERT INTO commerce_return_photos(id,case_id,content) VALUES($1,$2,$3)',[photoId,id,data]);return {id:photoId};
  });
 }
 async photo(id:string,photo:string){uuid(id);uuid(photo);const [row]=await this.db.query('SELECT content FROM commerce_return_photos WHERE id=$1 AND case_id=$2',[photo,id]);if(!row)throw new NotFoundException('Photo not found');return row.content as Buffer;}
}
