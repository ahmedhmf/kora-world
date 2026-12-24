import {BadRequestException,Injectable,Logger,NotFoundException,OnModuleDestroy,OnModuleInit} from '@nestjs/common';
import {createHash,createHmac,randomBytes,randomUUID} from 'node:crypto';
import {DataSource,EntityManager} from 'typeorm';
import {CommerceListingsService} from '../commerce-listings/commerce-listings.service';
import {WarehouseService} from '../warehouse/warehouse.service';
import {bearerToken,cart,CartLine} from './guest-checkout-policy';
import {confirmationConfig,sendOrderEmail} from './order-confirmation-email';
import {TurnstileVerifier} from './turnstile-verifier';

const hash=(token:string)=>createHash('sha256').update(token).digest('hex');
const randomToken=()=>randomBytes(32).toString('base64url');
const normalizedEmail=(value:string)=>value.trim().toLowerCase();
const secret=()=>process.env.COMMERCE_CART_RECOVERY_SECRET;
const emailHash=(email:string)=>secret()&&secret()!.length>=32?createHmac('sha256',secret()!).update(normalizedEmail(email)).digest('hex'):null;
export const cartRecoveryAvailable=()=>process.env.COMMERCE_CART_RECOVERY_ENABLED==='true'&&!!confirmationConfig()&&!!emailHash('probe');
export function reminderInput(raw:unknown){
  if(!raw||typeof raw!=='object'||Array.isArray(raw))throw new BadRequestException('Invalid reminder request');
  const b=raw as Record<string,unknown>;
  if(Object.keys(b).some(k=>!['items','email','locale','consent','turnstileToken'].includes(k))||b.consent!==true||(b.locale!=='en'&&b.locale!=='ar')||
    typeof b.email!=='string'||b.email.length>254||!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(b.email.trim())||
    typeof b.turnstileToken!=='string'||!b.turnstileToken||b.turnstileToken.length>2048)throw new BadRequestException('Invalid reminder request or consent');
  return {items:cart(b.items),email:normalizedEmail(b.email),locale:b.locale as 'en'|'ar',turnstileToken:b.turnstileToken};
}
// Called within successful order creation; no new email or attribution record is created here.
export async function markCartReminderOrder(m:EntityManager,orderId:number,token:string|undefined,email:string|undefined){
  const tokenHash=token?hash(token):null,eHash=email?emailHash(email):null;
  if(!tokenHash&&!eHash)return;
  await m.query(`UPDATE commerce_cart_reminders SET order_id=$1,
    conversion=CASE WHEN recovery_hash=$2 THEN 'link' WHEN manage_hash=$2 THEN 'browser' ELSE 'email' END,
    status=CASE WHEN status IN ('queued','sending') THEN 'cancelled' ELSE status END, email=NULL,items=NULL,updated_at=clock_timestamp()
    WHERE order_id IS NULL AND expires_at>clock_timestamp() AND stopped_at IS NULL
      AND ((manage_hash=$2 OR recovery_hash=$2) OR email_hash=$3)`,[orderId,tokenHash,eHash]);
}
const esc=(x:string)=>x.replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]!));
export function reminderEmail(email:string,locale:'en'|'ar',origin:string,token:string,sender:string){
  const ar=locale==='ar',t=(en:string,arabic:string)=>ar?arabic:en;
  const restore=origin+'/recover-cart.html#'+locale+'.restore.'+token,stop=origin+'/recover-cart.html#'+locale+'.stop.'+token;
  const subject=t('Your saved KORA cart','سلة كورا المحفوظة');
  const body=t('You asked us to send one reminder about your saved cart. You can review it and continue shopping if you like. Prices and stock may have changed; nothing is reserved.','طلبت منا إرسال تذكير واحد بسلتك المحفوظة. يمكنك مراجعتها ومتابعة التسوق إن رغبت. قد تتغير الأسعار والكميات المتاحة، ولا توجد منتجات محجوزة.');
  const cta=t('Review my cart','مراجعة سلتي'),optout=t('Stop future cart reminders','إيقاف تذكيرات السلة مستقبلاً');
  return {sender:{name:'KORA',email:sender},to:[{email}],subject,textContent:[subject,body,cta+': '+restore,optout+': '+stop].join('\n'),
    htmlContent:`<!doctype html><html lang="${locale}" dir="${ar?'rtl':'ltr'}"><body style="margin:0;background:#f4f4f4;color:#181818;font:16px Arial,sans-serif"><table role="presentation" width="100%" cellpadding="0" cellspacing="0"><tr><td align="center" style="padding:24px 12px"><table role="presentation" width="100%" style="max-width:560px;background:#fff" cellpadding="0" cellspacing="0"><tr><td style="background:#111;color:#fff;padding:22px;font-size:30px;font-weight:bold;letter-spacing:3px">KORA<span style="color:#ff0006">®</span></td></tr><tr><td style="padding:24px"><h1 style="font-size:23px">${esc(subject)}</h1><p>${esc(body)}</p><p style="margin:28px 0"><a href="${esc(restore)}" style="display:inline-block;background:#d90006;color:#fff;text-decoration:none;padding:14px 22px;font-weight:bold;border-radius:4px">${esc(cta)}</a></p><p style="font-size:12px;color:#555"><a href="${esc(stop)}">${esc(optout)}</a></p></td></tr></table></td></tr></table></body></html>`};
}

@Injectable()
export class CartRecoveryService implements OnModuleInit,OnModuleDestroy{
 private timer?:ReturnType<typeof setInterval>;
 private running=false;
 private lastCleanup=0;
 private logger=new Logger(CartRecoveryService.name);
 constructor(private readonly db:DataSource,private readonly listings:CommerceListingsService,private readonly warehouse:WarehouseService,private readonly turnstile:TurnstileVerifier){}
 private async checkCart(m:EntityManager,items:CartLine[],locale:'en'|'ar'){
  const stock=await this.warehouse.onlineStockQuantities(m,items.map(i=>i.productId));
  for(const item of items){
   const p=await this.listings.publishedProjectionInTransaction(m,item.slug,locale);
   if(!p?.variants.some(v=>v.productId===item.productId)||(stock.get(item.productId)??0)<item.quantity)return false;
  }
  return true;
 }
 async save(raw:unknown){
  if(!cartRecoveryAvailable()||process.env.COMMERCE_CHECKOUT_ENABLED!=='true'||process.env.COMMERCE_STOREFRONT_ENABLED!=='true')throw new NotFoundException('Cart reminders unavailable');
  const input=reminderInput(raw);
  await this.turnstile.verify(input.turnstileToken);
  const token=randomToken(),eHash=emailHash(input.email)!;
  await this.db.transaction('READ COMMITTED',async m=>{
   await m.query("SELECT pg_advisory_xact_lock(hashtextextended('cart-reminder:'||$1,0))",[eHash]);
   const [blocked]=await m.query(`SELECT 1 FROM commerce_cart_reminder_suppressions WHERE email_hash=$1
     UNION ALL SELECT 1 FROM commerce_cart_reminders WHERE email_hash=$1 AND consent_at>clock_timestamp()-interval '7 days' LIMIT 1`,[eHash]);
   if(!await this.checkCart(m,input.items,input.locale))throw new BadRequestException('Cart changed; refresh before saving');
   if(blocked)return; // same shape prevents email enumeration
   await m.query(`INSERT INTO commerce_cart_reminders(id,email,email_hash,items,locale,consent_version,send_after,expires_at,manage_hash)
    VALUES($1,$2,$3,$4::jsonb,$5,'s9-v1',clock_timestamp()+interval '2 hours',clock_timestamp()+interval '7 days',$6)`,
    [randomUUID(),input.email,eHash,JSON.stringify(input.items),input.locale,hash(token)]);
  });
  return {accepted:true,manageToken:token};
 }
 async recover(auth:unknown){
  const tokenHash=hash(bearerToken(auth));
  const [row]=await this.db.query(`SELECT items,locale FROM commerce_cart_reminders WHERE (manage_hash=$1 OR recovery_hash=$1)
    AND expires_at>clock_timestamp() AND stopped_at IS NULL AND order_id IS NULL AND items IS NOT NULL AND status NOT IN ('cancelled','expired')`,[tokenHash]);
  if(!row)throw new NotFoundException('Cart link unavailable');
  return {items:cart(row.items),locale:row.locale};
 }
 async stop(auth:unknown){
  const tokenHash=hash(bearerToken(auth));
  await this.db.transaction('READ COMMITTED',async m=>{
   const [row]=await m.query('SELECT email_hash FROM commerce_cart_reminders WHERE manage_hash=$1 OR recovery_hash=$1',[tokenHash]);
   if(!row)return;
   await m.query("SELECT pg_advisory_xact_lock(hashtextextended('cart-reminder:'||$1,0))",[row.email_hash]);
   await m.query('INSERT INTO commerce_cart_reminder_suppressions(email_hash) VALUES($1) ON CONFLICT DO NOTHING',[row.email_hash]);
   await m.query(`UPDATE commerce_cart_reminders SET stopped_at=COALESCE(stopped_at,clock_timestamp()),email=NULL,items=NULL,
     status=CASE WHEN status IN ('queued','sending') THEN 'cancelled' ELSE status END,updated_at=clock_timestamp()
     WHERE email_hash=$1`,[row.email_hash]);
  });
  return {accepted:true};
 }
 onModuleInit(){this.timer=setInterval(()=>void this.tick(),15000);this.timer.unref();}
 onModuleDestroy(){clearInterval(this.timer);}
 async tick(){
  if(this.running)return;
  this.running=true;
  try{
   if(Date.now()-this.lastCleanup>=3600000){
    await this.db.query("UPDATE commerce_cart_reminders SET email=NULL,items=NULL,status=CASE WHEN status='queued' THEN 'expired' ELSE status END WHERE expires_at<=clock_timestamp() AND (email IS NOT NULL OR items IS NOT NULL)");
    await this.db.query("DELETE FROM commerce_cart_reminders WHERE consent_at<clock_timestamp()-interval '90 days'");
    this.lastCleanup=Date.now();
   }
   const config=confirmationConfig();
   if(!cartRecoveryAvailable()||!config||process.env.COMMERCE_STOREFRONT_ENABLED!=='true'||process.env.COMMERCE_CHECKOUT_ENABLED!=='true')return;
   await this.db.query("UPDATE commerce_cart_reminders SET status='review',failure_code='uncertain',updated_at=clock_timestamp() WHERE status='sending' AND updated_at<clock_timestamp()-interval '2 minutes'");
   const token=randomToken();
   const [job]=await this.db.query(`WITH candidate AS (
    SELECT r.id FROM commerce_cart_reminders r WHERE status='queued' AND order_id IS NULL AND stopped_at IS NULL AND email IS NOT NULL
      AND send_after<=clock_timestamp() AND expires_at>clock_timestamp() AND attempts<4
      AND NOT EXISTS(SELECT 1 FROM commerce_cart_reminder_suppressions x WHERE x.email_hash=r.email_hash)
    ORDER BY send_after,id LIMIT 1 FOR UPDATE OF r SKIP LOCKED
   ) UPDATE commerce_cart_reminders r SET status='sending',attempts=attempts+1,recovery_hash=$1,updated_at=clock_timestamp()
    FROM candidate c WHERE r.id=c.id RETURNING r.id,r.email,r.items,r.locale,r.attempts,r.email_hash,r.consent_at`,[hash(token)]);
   if(!job)return;
   // Check catalog and order/opt-out state again immediately before sending.
   const valid=await this.db.transaction('REPEATABLE READ',m=>this.checkCart(m,cart(job.items),job.locale));
   const [ready]=await this.db.query(`SELECT 1 FROM commerce_cart_reminders r WHERE r.id=$1 AND r.status='sending' AND r.order_id IS NULL AND r.stopped_at IS NULL AND r.expires_at>clock_timestamp()
     AND NOT EXISTS(SELECT 1 FROM commerce_cart_reminder_suppressions s WHERE s.email_hash=r.email_hash)
     AND NOT EXISTS(SELECT 1 FROM commerce_orders o WHERE lower(o.customer_email)=r.email AND o.created_at>=r.consent_at)`,[job.id]);
   if(!valid||!ready){
    await this.db.query("UPDATE commerce_cart_reminders SET status='cancelled',failure_code='cart_changed_or_completed',email=NULL,items=NULL,recovery_hash=NULL,updated_at=clock_timestamp() WHERE id=$1 AND status='sending'",[job.id]);return;
   }
   const {status,code,messageId}=await sendOrderEmail(config.key,reminderEmail(job.email,job.locale,config.origin,token,config.sender),job.attempts);
   await this.db.query(`UPDATE commerce_cart_reminders SET status=$2,failure_code=NULLIF($3,''),provider_message_id=$4,
     recovery_hash=CASE WHEN $2 IN ('queued','failed') THEN NULL ELSE recovery_hash END,
     email=CASE WHEN $2='queued' THEN email ELSE NULL END,
     send_after=clock_timestamp()+interval '5 minutes',updated_at=clock_timestamp() WHERE id=$1 AND status='sending'`,[job.id,status,code,messageId]);
  }catch{this.logger.warn('Cart reminder worker could not complete its operation');}
  finally{this.running=false;}
 }
}
