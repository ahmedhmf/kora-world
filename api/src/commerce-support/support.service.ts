import {BadRequestException,ConflictException,ForbiddenException,HttpException,Injectable,NotFoundException,ServiceUnavailableException} from '@nestjs/common';
import {DataSource,EntityManager} from 'typeorm';
import {randomUUID,createHash} from 'node:crypto';
import {CustomerService} from '../commerce-customers/customer.service';
import {fields,revision,page,tokenHash,uuid,validToken,value} from '../commerce-customers/customer-policy';
import {TurnstileVerifier} from '../storefront/turnstile-verifier';
import {challengeInput} from '../storefront/guest-checkout-policy';
import {categories,choice,createInput,message,numeric,priorities,reference,statuses,supportEnabled,supportMail} from './support-policy';
type Db=Pick<EntityManager,'query'>;
const publicColumns='id,number,category,subject,status,created_at AS "createdAt",updated_at AS "updatedAt"';
const staffColumns=`t.id,t.number,t.category,t.subject,t.status,t.priority,t.name,t.email,t.phone,t.locale,t.customer_id AS "customerId",t.order_id AS "orderId",t.return_id AS "returnId",t.assigned_to AS "assignedTo",u.name AS "assignedName",t.revision,t.verified_at AS "verifiedAt",t.created_at AS "createdAt",t.updated_at AS "updatedAt",t.first_response_at AS "firstResponseAt",t.resolved_at AS "resolvedAt",o.state AS "orderStatus",sh.status AS "shipmentStatus",rc.status AS "returnStatus"`;
const joins=' FROM commerce_support_tickets t LEFT JOIN users u ON u.id=t.assigned_to LEFT JOIN commerce_orders o ON o.id=t.order_id LEFT JOIN commerce_shipments sh ON sh.order_id=t.order_id LEFT JOIN commerce_return_cases rc ON rc.id=t.return_id';
const redact=(r:any)=>({...r,reference:reference(r.number),number:undefined});
@Injectable()
export class SupportService{
 constructor(private db:DataSource,private customers:CustomerService,private challenge:TurnstileVerifier){}
 config(){return {enabled:supportEnabled(),guestAvailable:!!supportMail()&&!!process.env.COMMERCE_CHECKOUT_TURNSTILE_SECRET};}
 private enabled(){if(!supportEnabled())throw new NotFoundException('Support unavailable');}
 private async event(m:Db,id:string,action:string,actor:number|null,detail:object={}){await m.query('INSERT INTO commerce_support_events(ticket_id,action,actor_id,detail) VALUES($1,$2,$3,$4)',[id,action,actor,JSON.stringify(detail)]);}
 private async notify(m:Db,id:string,kind:string){await m.query('INSERT INTO commerce_support_emails(ticket_id,kind) VALUES($1,$2)',[id,kind]);}
 async create(raw:unknown,accountToken?:unknown,account=false){
  this.enabled();const b=createInput(raw,account);
  if(!account){if(!supportMail())throw new ServiceUnavailableException('Guest support email unavailable');await this.challenge.verify(challengeInput({turnstileToken:b.turnstileToken}));}
  return this.db.transaction(async m=>{
   const profile=account?await this.customers.require(accountToken,m):null;
   const email=profile?.email??b.email,name=profile?.name??b.name,phone=profile?.phone??b.phone;
   await m.query("SELECT pg_advisory_xact_lock(hashtextextended('support-email:'||$1,0))",[email]);
   const digest=createHash('sha256').update(JSON.stringify({locale:b.locale,category:b.category,subject:b.subject,message:b.message,orderId:b.orderId,returnId:b.returnId,name,email,phone,orderToken:b.orderToken?tokenHash(String(b.orderToken)):null})).digest('hex');
   const [existing]=await m.query('SELECT id,number,email,customer_id,request_hash FROM commerce_support_tickets WHERE request_key=$1',[b.requestKey]);
   if(existing){if(existing.email!==email||existing.customer_id!==(profile?.id??null)||existing.request_hash!==digest)throw new ConflictException('Request unavailable');return {id:existing.id,reference:reference(existing.number)};}
   const [limit]=await m.query("SELECT count(*)::int AS n FROM commerce_support_tickets WHERE email=$1 AND created_at>clock_timestamp()-interval '1 hour'",[email]);if(limit.n>=5)throw new HttpException('Too many support requests',429);
   let orderId:number|null=null;
   if(account&&b.orderId){const [o]=await m.query('SELECT order_id FROM commerce_customer_orders WHERE customer_id=$1 AND order_id=$2',[profile!.id,b.orderId]);if(!o)throw new NotFoundException('Order unavailable');orderId=o.order_id;}
   if(!account&&b.orderToken!==undefined&&b.orderToken!==null){
    if(!validToken(b.orderToken))throw new BadRequestException('Invalid order credential');
    const [o]=await m.query(`SELECT o.id FROM commerce_guest_checkouts g JOIN commerce_orders o ON o.id=g.order_id LEFT JOIN commerce_guest_order_emails e ON e.order_id=o.id
      WHERE lower(o.customer_email)=$2 AND g.tracking_expires_at>clock_timestamp() AND (g.token_hash=$1 OR e.recovery_hash=$1 OR EXISTS(SELECT 1 FROM commerce_guest_shipping_emails s WHERE s.order_id=o.id AND s.recovery_hash=$1) OR EXISTS(SELECT 1 FROM commerce_return_emails re JOIN commerce_return_cases r ON r.id=re.case_id WHERE r.order_id=o.id AND re.recovery_hash=$1))`,[tokenHash(b.orderToken),email]);
    if(!o)throw new NotFoundException('Order unavailable or email does not match');orderId=o.id;
   }
   if(b.returnId){const [r]=await m.query('SELECT id FROM commerce_return_cases WHERE id=$1 AND order_id=$2',[b.returnId,orderId]);if(!r)throw new NotFoundException('Return unavailable');}
   const id=randomUUID();const [ticket]=await m.query(`INSERT INTO commerce_support_tickets(id,request_key,customer_id,order_id,return_id,name,email,phone,locale,category,subject,status,verified_at,request_hash)
     VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,CASE WHEN $3::uuid IS NOT NULL THEN clock_timestamp() ELSE NULL END,$13) RETURNING number`,
     [id,b.requestKey,profile?.id??null,orderId,b.returnId,name,email,phone,b.locale,b.category,b.subject,profile?'open':'pending_verification',digest]);
   await m.query("INSERT INTO commerce_support_messages(ticket_id,kind,body) VALUES($1,'customer',$2)",[id,b.message]);
   await this.event(m,id,'created',null);await this.notify(m,id,profile?'received':'verify');
   return {id,reference:reference(ticket.number)};
  });
 }
 private async accountTicket(m:Db,id:string,token:unknown){const p=await this.customers.require(token,m);const [row]=await m.query('SELECT * FROM commerce_support_tickets WHERE id=$1 AND customer_id=$2 FOR UPDATE',[uuid(id),p.id]);if(!row)throw new NotFoundException('Ticket unavailable');return row;}
 private async guestTicket(m:Db,t:unknown){if(!validToken(t))throw new NotFoundException('Ticket unavailable');const [row]=await m.query('SELECT * FROM commerce_support_tickets WHERE guest_hash=$1 AND guest_expires_at>clock_timestamp() AND customer_id IS NULL FOR UPDATE',[tokenHash(t)]);if(!row)throw new NotFoundException('Ticket unavailable');return row;}
 private async publicDetail(m:Db,id:string){const [r]=await m.query('SELECT '+publicColumns+' FROM commerce_support_tickets WHERE id=$1',[id]);const messages=await m.query(`SELECT id,kind,body,created_at AS "createdAt" FROM commerce_support_messages WHERE ticket_id=$1 AND kind IN ('customer','staff') ORDER BY id ASC LIMIT 500`,[id]);return {...redact(r),messages};}
 async guestVerify(t:unknown){this.enabled();return this.db.transaction(async m=>{const r=await this.guestTicket(m,t);if(!r.verified_at){await m.query("UPDATE commerce_support_tickets SET verified_at=clock_timestamp(),status='open',revision=revision+1,updated_at=clock_timestamp() WHERE id=$1",[r.id]);await this.event(m,r.id,'verified',null);}return this.publicDetail(m,r.id);});}
 async guestDetail(t:unknown){this.enabled();return this.db.transaction(async m=>{const r=await this.guestTicket(m,t);if(!r.verified_at)throw new ForbiddenException('Confirm your support email');return this.publicDetail(m,r.id);});}
 async accountList(token:unknown,offset:unknown){this.enabled();const p=await this.customers.require(token),off=page(offset);const r=await this.db.query('SELECT '+publicColumns+' FROM commerce_support_tickets WHERE customer_id=$1 ORDER BY updated_at DESC,id LIMIT 26 OFFSET $2',[p.id,off]);return {items:r.slice(0,25).map(redact),nextOffset:r.length>25?off+25:null};}
 async accountDetail(id:string,t:unknown){this.enabled();return this.db.transaction(async m=>{await this.accountTicket(m,id,t);return this.publicDetail(m,id);});}
 async customerReply(raw:unknown,t:unknown,id?:string){this.enabled();const b=fields(raw,['message']),body=message(b.message);return this.db.transaction(async m=>{
   const r=id?await this.accountTicket(m,id,t):await this.guestTicket(m,t);if(!r.verified_at||r.status==='closed')throw new ConflictException('Ticket unavailable for replies');
   await this.limitMessages(m,r.id,'customer');
   await m.query("INSERT INTO commerce_support_messages(ticket_id,kind,body) VALUES($1,'customer',$2)",[r.id,body]);
   await m.query("UPDATE commerce_support_tickets SET status='open',resolved_at=NULL,updated_at=clock_timestamp(),revision=revision+1 WHERE id=$1",[r.id]);await this.event(m,r.id,'customer_reply',null);
   return this.publicDetail(m,r.id);
 });}
 private async limitMessages(m:Db,id:string,kind:string){const [n]=await m.query("SELECT count(*)::int AS total,count(*) FILTER(WHERE kind=$2 AND created_at>clock_timestamp()-interval '1 minute')::int AS recent FROM commerce_support_messages WHERE ticket_id=$1",[id,kind]);if(n.total>=500||n.recent>=5)throw new HttpException('Message limit reached',429);}
 async staffList(query:Record<string,unknown>){const q=query.search===undefined?'':value(query.search,100,false),off=page(query.offset),status=query.status?choice(query.status,['pending_verification',...statuses]):null,priority=query.priority?choice(query.priority,priorities):null,category=query.category?choice(query.category,categories):null;
  const rows=await this.db.query('SELECT '+staffColumns+joins+` WHERE ($1::text='' OR strpos(lower(t.subject||' '||t.email||' '||t.name||' '||'KS-'||lpad(t.number::text,GREATEST(6,length(t.number::text)),'0')),lower($1))>0)
   AND ($2::text IS NULL OR t.status=$2) AND ($3::text IS NULL OR t.priority=$3) AND ($4::text IS NULL OR t.category=$4) ORDER BY CASE t.priority WHEN 'urgent' THEN 0 WHEN 'high' THEN 1 WHEN 'normal' THEN 2 ELSE 3 END,t.updated_at DESC,t.id LIMIT 26 OFFSET $5`,[q,status,priority,category,off]);
  return {items:rows.slice(0,25).map(redact),nextOffset:rows.length>25?off+25:null};}
 async staffDetail(id:string,m:Db=this.db){uuid(id);const [r]=await m.query('SELECT '+staffColumns+joins+' WHERE t.id=$1',[id]);if(!r)throw new NotFoundException('Ticket unavailable');
  const messages=await m.query('SELECT m.id,m.kind,m.body,m.created_at AS "createdAt",u.name AS "actorName" FROM commerce_support_messages m LEFT JOIN users u ON u.id=m.actor_id WHERE m.ticket_id=$1 ORDER BY m.id LIMIT 500',[id]);
  const events=await m.query('SELECT e.id,e.action,e.detail,e.created_at AS "createdAt",u.name AS "actorName" FROM commerce_support_events e LEFT JOIN users u ON u.id=e.actor_id WHERE e.ticket_id=$1 ORDER BY e.id DESC LIMIT 200',[id]);
  const emails=await m.query('SELECT id,kind,status,created_at AS "createdAt" FROM commerce_support_emails WHERE ticket_id=$1 ORDER BY id DESC LIMIT 100',[id]);return {...redact(r),messages,events,emails};}
 async staffUpdate(id:string,raw:unknown,actor:number){uuid(id);const b=fields(raw,['revision','status','priority','assignedTo','message','kind']);const rev=revision(b.revision);
  return this.db.transaction(async m=>{
   const [r]=await m.query('SELECT * FROM commerce_support_tickets WHERE id=$1 FOR UPDATE',[id]);if(!r)throw new NotFoundException('Ticket unavailable');if(r.revision!==rev)throw new ConflictException('Ticket changed; reload');
   const st=b.status===undefined?r.status:choice(b.status,statuses),pr=b.priority===undefined?r.priority:choice(b.priority,priorities),ass=b.assignedTo===undefined?r.assigned_to:b.assignedTo===null?null:numeric(b.assignedTo);
   if(ass!==null){const [u]=await m.query("SELECT id FROM users WHERE id=$1 AND role IN ('admin','employee')",[ass]);if(!u)throw new BadRequestException('Invalid employee');}
   const body=b.message===undefined?null:message(b.message),kind=body?choice(b.kind,['staff','note']):null;
   if(!r.verified_at&&(kind==='staff'||st!==r.status))throw new ConflictException('Guest email is not verified');
   if(kind==='staff'&&r.status==='closed'&&st==='closed')throw new ConflictException('Reopen ticket before replying');
   if(body){await this.limitMessages(m,id,kind!);await m.query('INSERT INTO commerce_support_messages(ticket_id,kind,actor_id,body) VALUES($1,$2,$3,$4)',[id,kind,actor,body]);}
   await m.query(`UPDATE commerce_support_tickets SET status=$2,priority=$3,assigned_to=$4,revision=revision+1,updated_at=clock_timestamp(),
    first_response_at=CASE WHEN $5::boolean THEN COALESCE(first_response_at,clock_timestamp()) ELSE first_response_at END,
    resolved_at=CASE WHEN $2::varchar IN ('resolved','closed') THEN COALESCE(resolved_at,clock_timestamp()) ELSE NULL END WHERE id=$1`,[id,st,pr,ass,kind==='staff']);
   await this.event(m,id,'staff_update',actor,{from:r.status,to:st,priority:pr,assignedTo:ass,kind});
   if(kind==='staff')await this.notify(m,id,'reply');else if(st!==r.status&&r.verified_at)await this.notify(m,id,'status');
   return this.staffDetail(id,m);
  });}
 async resendVerification(id:string,actor:number){uuid(id);if(!supportMail())throw new ServiceUnavailableException('Guest support email unavailable');
  return this.db.transaction(async m=>{const [r]=await m.query('SELECT * FROM commerce_support_tickets WHERE id=$1 FOR UPDATE',[id]);if(!r||r.verified_at||r.customer_id)throw new ConflictException('Ticket no longer requires verification');
   const [n]=await m.query("SELECT count(*)::int AS total,count(*) FILTER(WHERE status IN ('queued','sending') OR created_at>clock_timestamp()-interval '15 minutes')::int AS recent FROM commerce_support_emails WHERE ticket_id=$1 AND kind='verify'",[id]);
   if(n.total>=3||n.recent>0)throw new ConflictException('Verification already queued or rate limited');
   await this.notify(m,id,'verify');await this.event(m,id,'verification_resent',actor);return this.staffDetail(id,m);
  });}
 async staffUsers(){return this.db.query("SELECT id,name FROM users WHERE role IN ('admin','employee') ORDER BY name,id");}
 async stats(){const [r]=await this.db.query(`SELECT count(*) FILTER(WHERE status IN ('open','in_progress','waiting_customer'))::int AS active,
    count(*) FILTER(WHERE status='pending_verification')::int AS "pendingVerification",count(*) FILTER(WHERE status IN ('open','in_progress','waiting_customer') AND assigned_to IS NULL)::int AS unassigned,
    count(*) FILTER(WHERE status IN ('open','in_progress','waiting_customer') AND priority IN ('high','urgent'))::int AS urgent,
    count(*) FILTER(WHERE resolved_at>=clock_timestamp()-interval '30 days')::int AS "resolved30d",
    round(avg(extract(epoch FROM (first_response_at-verified_at))/3600) FILTER(WHERE first_response_at>=clock_timestamp()-interval '30 days')::numeric,1)::float AS "responseHours",
    round(avg(extract(epoch FROM (resolved_at-verified_at))/3600) FILTER(WHERE resolved_at>=clock_timestamp()-interval '30 days')::numeric,1)::float AS "resolutionHours" FROM commerce_support_tickets`);return r;}
}
