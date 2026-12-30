import {BadRequestException,ConflictException,ForbiddenException,HttpException,Injectable,NotFoundException,ServiceUnavailableException,UnauthorizedException} from '@nestjs/common';
import {DataSource,EntityManager} from 'typeorm';
import {randomUUID} from 'node:crypto';
import {accountEnabled,accountMailConfig,email,fields,hashPassword,locale,newToken,page,password,phone,revision,tokenHash,uuid,validToken,value,verifyPassword} from './customer-policy';
import {GuestCheckoutService} from '../storefront/guest-checkout.service';
import {TurnstileVerifier} from '../storefront/turnstile-verifier';
import {challengeInput} from '../storefront/guest-checkout-policy';
import {ReturnsService} from '../commerce-returns/returns.service';
import {shippingRegionLabel} from '../commerce-orders/shipping-regions';
const profileSql='SELECT id,email,name,phone,revision,verified_at AS "verifiedAt" FROM commerce_customers';
const orderSummary=`SELECT o.id,'KORA-'||lpad(o.id::text,GREATEST(7,length(o.id::text)),'0') AS "orderNumber",o.created_at AS "createdAt",
 CASE WHEN o.state='awaiting_payment' AND r.status='held' AND r.expires_at<=statement_timestamp() THEN 'expired' ELSE o.state END AS status,
 o.payment_status AS "paymentStatus",o.total_minor AS "totalMinor",s.status AS "shipmentStatus",
 (SELECT COALESCE(sum(t.amount_minor),0)::int FROM commerce_payment_transactions t WHERE t.order_id=o.id AND t.kind='refund') AS "refundedMinor"
 FROM commerce_customer_orders co JOIN commerce_orders o ON o.id=co.order_id JOIN commerce_stock_reservations r ON r.reference=o.reservation_reference LEFT JOIN commerce_shipments s ON s.order_id=o.id`;
type Profile={id:string;email:string;name:string;phone:string|null;revision:number;verifiedAt:string};
@Injectable()
export class CustomerService{
 constructor(private db:DataSource,private checkout:GuestCheckoutService,private returns:ReturnsService,private turnstile:TurnstileVerifier){}
 private enabled(){if(!accountEnabled())throw new NotFoundException('Customer accounts unavailable');}
 async current(token:unknown,m:Pick<EntityManager,'query'>=this.db):Promise<Profile|null>{
  if(!accountEnabled()||!validToken(token))return null;
  const [p]=await m.query(profileSql+' WHERE active AND EXISTS(SELECT 1 FROM commerce_customer_sessions s WHERE s.customer_id=commerce_customers.id AND token_hash=$1 AND expires_at>clock_timestamp())',[tokenHash(token)]);return p??null;
 }
 async require(token:unknown,m:Pick<EntityManager,'query'>=this.db){this.enabled();const p=await this.current(token,m);if(!p)throw new UnauthorizedException('Sign in to your account');return p;}
 async session(token:unknown){return {enabled:accountEnabled(),emailAvailable:!!accountMailConfig()&&!!process.env.COMMERCE_CHECKOUT_TURNSTILE_SECRET,profile:await this.current(token)};}
 async request(raw:unknown,kind:'register'|'reset'){
  this.enabled();if(!accountMailConfig())throw new ServiceUnavailableException('Account email unavailable');
  const b=fields(raw,['email','locale','turnstileToken']),target=email(b.email),lang=locale(b.locale);
  await this.turnstile.verify(challengeInput({turnstileToken:b.turnstileToken}));
  await this.db.transaction(async m=>{
   await m.query("SELECT pg_advisory_xact_lock(hashtextextended('customer-email:'||$1,0))",[target]);
   const [recent]=await m.query("SELECT 1 FROM commerce_customer_challenges WHERE email=$1 AND kind=$2 AND created_at>clock_timestamp()-interval '2 minutes' LIMIT 1",[target,kind]);if(recent)return;
   const [customer]=await m.query('SELECT active FROM commerce_customers WHERE email=$1',[target]);
   if((kind==='register'&&customer)||(kind==='reset'&&!customer?.active))return;
   await m.query('INSERT INTO commerce_customer_challenges(id,email,kind,locale) VALUES($1,$2,$3,$4)',[randomUUID(),target,kind,lang]);
  });return {accepted:true};
 }
 private async issue(m:EntityManager,id:string){const token=newToken();await m.query("INSERT INTO commerce_customer_sessions(token_hash,customer_id,expires_at) VALUES($1,$2,clock_timestamp()+interval '7 days')",[tokenHash(token),id]);return token;}
 async complete(raw:unknown){
  this.enabled();const b=fields(raw,['token','kind','password','name']);
  if(!validToken(b.token)||!['register','reset'].includes(b.kind as string))throw new BadRequestException('Invalid or expired link');
  const h=tokenHash(b.token),p=password(b.password),kind=b.kind as string,name=kind==='register'?value(b.name,160):null;
  const [initial]=await this.db.query("SELECT email FROM commerce_customer_challenges WHERE token_hash=$1 AND kind=$2 AND status IN ('sending','sent','review') AND expires_at>clock_timestamp()",[h,kind]);
  if(!initial)throw new BadRequestException('Invalid or expired link');
  const hashed=await hashPassword(p);
  return this.db.transaction(async m=>{
   await m.query("SELECT pg_advisory_xact_lock(hashtextextended('customer-email:'||$1,0))",[initial.email]);
   const [challenge]=await m.query("SELECT id,email FROM commerce_customer_challenges WHERE token_hash=$1 AND kind=$2 AND status IN ('sending','sent','review') AND expires_at>clock_timestamp() FOR UPDATE",[h,kind]);if(!challenge)throw new BadRequestException('Invalid or expired link');
   const [existing]=await m.query('SELECT id,active FROM commerce_customers WHERE email=$1 FOR UPDATE',[challenge.email]);let id:string;
   if(kind==='register'){if(existing)throw new ConflictException('Link invalid; sign in or request a new link');id=randomUUID();await m.query('INSERT INTO commerce_customers(id,email,name,password_hash) VALUES($1,$2,$3,$4)',[id,challenge.email,name,hashed]);}
   else{if(!existing?.active)throw new BadRequestException('Invalid or expired link');id=existing.id;await m.query('UPDATE commerce_customers SET password_hash=$2,revision=revision+1,updated_at=clock_timestamp() WHERE id=$1',[id,hashed]);await m.query('DELETE FROM commerce_customer_sessions WHERE customer_id=$1',[id]);}
   await m.query("UPDATE commerce_customer_challenges SET status='used',token_hash=NULL,updated_at=clock_timestamp() WHERE email=$1 AND kind=$2 AND status<>'used'",[challenge.email,kind]);
   await m.query('DELETE FROM commerce_customer_login_limits WHERE email=$1',[challenge.email]);
   if(kind==='reset')return {token:null,profile:null};
   const token=await this.issue(m,id);const [profile]=await m.query(profileSql+' WHERE id=$1',[id]);return {token,profile};
  });
 }
 async login(raw:unknown){
  this.enabled();const b=fields(raw,['email','password']),target=email(b.email),p=password(b.password,false);
  const [limit]=await this.db.query(`INSERT INTO commerce_customer_login_limits(email) VALUES($1) ON CONFLICT(email) DO UPDATE SET
    attempts=CASE WHEN commerce_customer_login_limits.window_started_at<clock_timestamp()-interval '15 minutes' THEN 1 ELSE LEAST(commerce_customer_login_limits.attempts+1,1000) END,
    window_started_at=CASE WHEN commerce_customer_login_limits.window_started_at<clock_timestamp()-interval '15 minutes' THEN clock_timestamp() ELSE commerce_customer_login_limits.window_started_at END RETURNING attempts`,[target]);
  if(limit.attempts>8)throw new HttpException('Try again later',429);
  const [customer]=await this.db.query('SELECT id,password_hash,active FROM commerce_customers WHERE email=$1',[target]);
  if(!await verifyPassword(p,customer?.password_hash)||!customer?.active)throw new UnauthorizedException('Invalid email or password');
  return this.db.transaction(async m=>{
   const [latest]=await m.query('SELECT id,password_hash,active FROM commerce_customers WHERE id=$1 FOR UPDATE',[customer.id]);if(!latest?.active||latest.password_hash!==customer.password_hash)throw new UnauthorizedException('Invalid email or password');
   await m.query('DELETE FROM commerce_customer_login_limits WHERE email=$1',[target]);await m.query('DELETE FROM commerce_customer_sessions WHERE customer_id=$1 AND expires_at<=clock_timestamp()',[customer.id]);
   // Cap concurrent customer sessions without using or modifying staff authentication.
   await m.query('DELETE FROM commerce_customer_sessions WHERE token_hash IN (SELECT token_hash FROM commerce_customer_sessions WHERE customer_id=$1 ORDER BY created_at DESC OFFSET 9)',[customer.id]);
   const token=await this.issue(m,customer.id),[profile]=await m.query(profileSql+' WHERE id=$1',[customer.id]);return {token,profile};
  });
 }
 async logout(token:unknown){if(validToken(token))await this.db.query('DELETE FROM commerce_customer_sessions WHERE token_hash=$1',[tokenHash(token)]);return {ok:true};}
 async updateProfile(token:unknown,raw:unknown){const b=fields(raw,['name','phone','revision']),name=value(b.name,160),mobile=phone(b.phone,false),rev=revision(b.revision);
  return this.db.transaction(async m=>{const p=await this.require(token,m);const rows=await m.query('UPDATE commerce_customers SET name=$2,phone=$3,revision=revision+1,updated_at=clock_timestamp() WHERE id=$1 AND active AND revision=$4 RETURNING id',[p.id,name,mobile,rev]);
   if(!(Array.isArray(rows[0])?rows[0].length:rows[0]?.id))throw new ConflictException('Profile changed; reload');const [profile]=await m.query(profileSql+' WHERE id=$1',[p.id]);return profile;});}
 private addressList(m:Pick<EntityManager,'query'>,id:string){return m.query('SELECT id,label,recipient_name AS "recipientName",phone,governorate,city,address,revision FROM commerce_customer_addresses WHERE customer_id=$1 ORDER BY created_at,id',[id]);}
 async addresses(token:unknown){return this.db.transaction('REPEATABLE READ',async m=>{const p=await this.require(token,m);const regions=(await m.query('SELECT governorate FROM commerce_shipping_rates WHERE active ORDER BY governorate')).map((r:{governorate:string})=>shippingRegionLabel(r.governorate));return {items:await this.addressList(m,p.id),regions};});}
 async saveAddress(token:unknown,raw:unknown){
  const b=fields(raw,['id','revision','label','recipientName','phone','governorate','city','address']),id=b.id===undefined?null:uuid(b.id),rev=id?revision(b.revision):null;
  const input=[value(b.label,60),value(b.recipientName,160),phone(b.phone),value(b.governorate,100),value(b.city,100),value(b.address,500)];
  return this.db.transaction(async m=>{const p=await this.require(token,m);await m.query('SELECT id FROM commerce_customers WHERE id=$1 FOR UPDATE',[p.id]);const [region]=await m.query('SELECT id FROM commerce_shipping_rates WHERE active AND governorate=$1',[input[3]]);if(!region)throw new BadRequestException('Select an available governorate');
    if(id){const rows=await m.query('UPDATE commerce_customer_addresses SET label=$3,recipient_name=$4,phone=$5,governorate=$6,city=$7,address=$8,revision=revision+1 WHERE id=$1 AND customer_id=$2 AND revision=$9 RETURNING id',[id,p.id,...input,rev]);if(!(Array.isArray(rows[0])?rows[0].length:rows[0]?.id))throw new ConflictException('Address unavailable or changed');}
    else{const [n]=await m.query('SELECT count(*)::int AS n FROM commerce_customer_addresses WHERE customer_id=$1',[p.id]);if(n.n>=10)throw new ConflictException('Maximum ten addresses');await m.query('INSERT INTO commerce_customer_addresses(id,customer_id,label,recipient_name,phone,governorate,city,address) VALUES($1,$2,$3,$4,$5,$6,$7,$8)',[randomUUID(),p.id,...input]);}
    return this.addressList(m,p.id);
  });
 }
 async removeAddress(token:unknown,raw:unknown){const b=fields(raw,['id','revision']),id=uuid(b.id),rev=revision(b.revision);return this.db.transaction(async m=>{const p=await this.require(token,m);const rows=await m.query('DELETE FROM commerce_customer_addresses WHERE id=$1 AND customer_id=$2 AND revision=$3 RETURNING id',[id,p.id,rev]);if(!(Array.isArray(rows[0])?rows[0].length:rows[0]?.id))throw new ConflictException('Address unavailable or changed');return this.addressList(m,p.id);});}
 async claim(token:unknown,raw:unknown){
  const b=fields(raw,['orderToken']);if(!validToken(b.orderToken))throw new BadRequestException('Invalid private order credential');const h=tokenHash(b.orderToken);
  return this.db.transaction(async m=>{const p=await this.require(token,m);
   const [o]=await m.query(`SELECT o.id FROM commerce_guest_checkouts g JOIN commerce_orders o ON o.id=g.order_id LEFT JOIN commerce_guest_order_emails e ON e.order_id=o.id
    WHERE lower(o.customer_email)= $2 AND g.tracking_expires_at>clock_timestamp() AND (g.token_hash=$1 OR e.recovery_hash=$1 OR EXISTS(SELECT 1 FROM commerce_guest_shipping_emails s WHERE s.order_id=o.id AND s.recovery_hash=$1) OR EXISTS(SELECT 1 FROM commerce_return_emails re JOIN commerce_return_cases rc ON rc.id=re.case_id WHERE rc.order_id=o.id AND re.recovery_hash=$1))`,[h,p.email]);if(!o)throw new NotFoundException('Order unavailable or email does not match');
   await m.query('INSERT INTO commerce_customer_orders(order_id,customer_id) VALUES($1,$2) ON CONFLICT DO NOTHING',[o.id,p.id]);const [link]=await m.query('SELECT customer_id FROM commerce_customer_orders WHERE order_id=$1',[o.id]);if(link.customer_id!==p.id)throw new NotFoundException('Order unavailable');return {id:o.id,orderNumber:'KORA-'+String(o.id).padStart(7,'0')};
  });
 }
 private async owned(m:Pick<EntityManager,'query'>,token:unknown,id:number){if(!Number.isInteger(id)||id<1)throw new NotFoundException('Order unavailable');const p=await this.require(token,m);const [r]=await m.query('SELECT order_id FROM commerce_customer_orders WHERE order_id=$1 AND customer_id=$2',[id,p.id]);if(!r)throw new NotFoundException('Order unavailable');return p;}
 async orders(token:unknown,offset:unknown){const off=page(offset);return this.db.transaction('REPEATABLE READ',async m=>{const p=await this.require(token,m);const rows=await m.query(orderSummary+' WHERE co.customer_id=$1 ORDER BY o.id DESC LIMIT 26 OFFSET $2',[p.id,off]);return {items:rows.slice(0,25),nextOffset:rows.length>25?off+25:null};});}
 async order(token:unknown,id:number){return this.db.transaction('REPEATABLE READ',async m=>{await this.owned(m,token,id);return this.checkout.tracking(m,id,true);});}
 async returnStatus(token:unknown,id:number){return this.db.transaction('REPEATABLE READ',async m=>{await this.owned(m,token,id);return this.returns.statusForOrder(m,id);});}
 async returnRequest(token:unknown,id:number,raw:unknown){await this.owned(this.db,token,id);return this.returns.create(id,raw,null,true);}
 async returnPhoto(token:unknown,id:number,caseId:string,file:any){await this.owned(this.db,token,id);return this.returns.uploadForOrder(id,caseId,file);}
 async staffList(search:unknown,offset:unknown){const q=search===undefined?'':value(search,100,false),off=page(offset);const rows=await this.db.query(`SELECT c.id,c.name,c.email,c.phone,c.active,c.revision,c.verified_at AS "verifiedAt",c.created_at AS "createdAt",
  (SELECT count(*)::int FROM commerce_customer_orders co WHERE co.customer_id=c.id) AS "orderCount" FROM commerce_customers c WHERE ($1::text='' OR strpos(lower(c.name||' '||c.email||' '||COALESCE(c.phone,'')),lower($1::text))>0) ORDER BY c.created_at DESC,c.id LIMIT 26 OFFSET $2`,[q,off]);return {items:rows.slice(0,25),nextOffset:rows.length>25?off+25:null};}
 async staffOrders(id:string,offset:unknown){uuid(id);const off=page(offset);const rows=await this.db.query(orderSummary+' WHERE co.customer_id=$1 ORDER BY o.id DESC LIMIT 26 OFFSET $2',[id,off]);return {items:rows.slice(0,25),nextOffset:rows.length>25?off+25:null};}
 async staffActive(id:string,raw:unknown){uuid(id);const b=fields(raw,['active','revision']);if(typeof b.active!=='boolean')throw new BadRequestException('Invalid status');const rev=revision(b.revision);
  return this.db.transaction(async m=>{const rows=await m.query('UPDATE commerce_customers SET active=$2,revision=revision+1,updated_at=clock_timestamp() WHERE id=$1 AND revision=$3 RETURNING id',[id,b.active,rev]);if(!(Array.isArray(rows[0])?rows[0].length:rows[0]?.id))throw new ConflictException('Account changed; reload');if(!b.active)await m.query('DELETE FROM commerce_customer_sessions WHERE customer_id=$1',[id]);return {ok:true};});}
}
