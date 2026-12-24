import { createHash, randomBytes } from 'node:crypto';
import { Injectable, Logger, OnModuleDestroy, OnModuleInit } from '@nestjs/common';
import { DataSource } from 'typeorm';

const hash=(token:string)=>createHash('sha256').update(token).digest('hex');
const escape=(value:unknown)=>String(value??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]!));
const email=/^[^\s@]+@[^\s@]+\.[^\s@]+$/;
export function confirmationConfig(env=process.env){
  if(env.COMMERCE_ORDER_EMAIL_ENABLED!=='true'||env.COMMERCE_ORDER_EMAIL_LINK_TRACKING_DISABLED!=='true')return null;
  const key=env.COMMERCE_BREVO_API_KEY,sender=env.COMMERCE_ORDER_EMAIL_SENDER,origin=env.COMMERCE_ORDER_EMAIL_ORIGIN;
  if(!key||!sender||!email.test(sender)||!origin)return null;
  try {
    const url=new URL(origin);
    if(url.protocol!=='https:'||url.username||url.password||url.pathname!=='/'||url.search||url.hash)return null;
    if(env.NODE_ENV==='production'&&url.origin!=='https://korafc.com')return null;
    if(env.NODE_ENV!=='production'&&['korafc.com','www.korafc.com'].includes(url.hostname))return null;
    return {key,sender,origin:url.origin};
  }catch{return null;}
}
type Line={name:string;size:string|null;color:string|null;quantity:number;lineTotalMinor:number};
export type EmailOrder={order_id:number;locale:'en'|'ar';customer_email:string;payment_method:'cod'|'prepaid';subtotal_minor:number;shipping_minor:number;discount_minor:number;total_minor:number;public_lines:Line[];attempts:number;tracking_expires_at:Date|string};

export function orderEmail(order:EmailOrder,link:string,sender:string){
  const ar=order.locale==='ar',t=(en:string,arabic:string)=>ar?arabic:en;
  const orderNumber='KORA-'+String(order.order_id).padStart(7,'0');
  const money=(minor:number)=>new Intl.NumberFormat(ar?'ar-EG':'en-EG',{style:'currency',currency:'EGP',currencyDisplay:'code'}).format(minor/100);
  const subject=t('Order confirmed · ','تم تأكيد طلبك · ')+orderNumber;
  const payment=order.payment_method==='cod'?t('Pay on delivery','الدفع عند الاستلام'):t('Payment verified','تم التحقق من الدفع');
  const lines=order.public_lines.map(l=>({name:[l.name,l.size,l.color].filter(Boolean).join(' · '),quantity:l.quantity,total:money(l.lineTotalMinor)}));
  const totals=[[t('Subtotal','الإجمالي الفرعي'),money(order.subtotal_minor)],...(order.discount_minor?[[t('Discount','الخصم'),'−'+money(order.discount_minor)]]:[]),[t('Delivery','الشحن'),money(order.shipping_minor)],[t('Total (tax included)','الإجمالي شامل الضريبة'),money(order.total_minor)]];
  const note=t('Keep this private link. Anyone with it can view the order summary, delivery status and request returns until it expires.','احتفظ بهذا الرابط الخاص. يمكن لأي شخص لديه الرابط عرض ملخص الطلب وحالة التوصيل وطلب الإرجاع حتى انتهاء صلاحيته.');
  const until=new Intl.DateTimeFormat(ar?'ar-EG':'en-EG',{dateStyle:'long',timeZone:'Africa/Cairo'}).format(new Date(order.tracking_expires_at));
  const expires=t('Tracking available until: ','التتبع متاح حتى: ')+until;
  const textContent=[subject,t('Thank you for choosing KORA.','شكراً لاختيارك كورا.'),payment,...lines.map(l=>l.name+' × '+l.quantity+' — '+l.total),...totals.map(([a,b])=>a+': '+b),t('Track your order','تتبع طلبك')+': '+link,note,expires].join('\n');
  const htmlContent=`<!doctype html><html lang="${ar?'ar':'en'}" dir="${ar?'rtl':'ltr'}"><body style="margin:0;background:#f4f4f4;font-family:Arial,sans-serif;color:#181818"><table role="presentation" width="100%" cellpadding="0" cellspacing="0"><tr><td align="center" style="padding:24px 12px"><table role="presentation" width="100%" style="max-width:560px;background:#fff;border-radius:12px;overflow:hidden" cellpadding="0" cellspacing="0"><tr><td style="background:#111;color:#fff;padding:22px;font-size:30px;font-weight:bold;letter-spacing:3px">KORA<span style="color:#ff0006">®</span></td></tr><tr><td style="padding:24px"><h1 style="font-size:23px;margin:0 0 12px">${escape(subject)}</h1><p>${t('Thank you for choosing KORA.','شكراً لاختيارك كورا.')}<br>${escape(payment)}</p><table width="100%" cellpadding="9" cellspacing="0" style="border-collapse:collapse;font-size:15px">${lines.map(l=>`<tr><td style="border-bottom:1px solid #eee">${escape(l.name)} × ${l.quantity}</td><td dir="ltr" style="border-bottom:1px solid #eee;white-space:nowrap">${escape(l.total)}</td></tr>`).join('')}${totals.map(([a,b],i)=>`<tr style="${i===totals.length-1?'font-weight:bold;background:#eee':''}"><td>${escape(a)}</td><td dir="ltr">${escape(b)}</td></tr>`).join('')}</table><p style="margin:28px 0"><a href="${escape(link)}" style="display:inline-block;background:#d90006;color:#fff;text-decoration:none;padding:14px 22px;font-weight:bold;border-radius:4px">${t('Track your order','تتبع طلبك')}</a></p><p style="font-size:12px;color:#555">${escape(note)}<br>${escape(expires)}</p></td></tr></table></td></tr></table></body></html>`;
  return {sender:{name:'KORA',email:sender},to:[{email:order.customer_email}],subject,htmlContent,textContent};
}

// Shared by the two durable queues. Never report raw provider bodies or credentials.
export async function sendOrderEmail(key:string,payload:unknown,attempts:number){
      let status='review',code='uncertain',messageId:string|null=null;
      try{
        const res=await fetch('https://api.brevo.com/v3/smtp/email',{method:'POST',headers:{'api-key':key,'Content-Type':'application/json'},
          redirect:'error',signal:AbortSignal.timeout(10000),body:JSON.stringify(payload)});
        if(res.ok){
          const body=await res.json() as {messageId?:unknown};
          if(typeof body.messageId==='string'&&body.messageId.length<=255&&body.messageId.length>0){status='sent';code='';messageId=body.messageId;}
        }else if(res.status===429){status=attempts<4?'queued':'failed';code='rate_limited';}
        else if(res.status>=400&&res.status<500&&res.status!==408){status='failed';code='provider_rejected';}
      }catch{/* Unknown outcome: no auto retry. Never log response/request or credentials. */}
  return {status,code,messageId};
}

@Injectable()
export class OrderConfirmationEmail implements OnModuleInit,OnModuleDestroy {
  private readonly logger=new Logger(OrderConfirmationEmail.name);
  private timer?:ReturnType<typeof setInterval>;
  private running=false;
  constructor(private readonly db:DataSource){}
  onModuleInit(){
    if(!confirmationConfig()){
      if(process.env.COMMERCE_ORDER_EMAIL_ENABLED==='true')this.logger.warn('Order email worker paused: configuration incomplete or invalid');
      return;
    }
    this.timer=setInterval(()=>void this.tick(),15000);
    this.timer.unref();
  }
  onModuleDestroy(){clearInterval(this.timer);}
  async tick(){
    const config=confirmationConfig();
    if(!config||this.running)return;
    this.running=true;
    try{
      // Ambiguous delivery must be reviewed, not automatically resent. Keep the link valid if delivery succeeded.
      await this.db.query("UPDATE commerce_guest_order_emails SET status='review',failure_code='uncertain',updated_at=clock_timestamp() WHERE status='sending' AND updated_at<clock_timestamp()-interval '2 minutes'");
      await this.db.query(`UPDATE commerce_guest_order_emails e SET status='cancelled',updated_at=clock_timestamp() FROM commerce_orders o,commerce_guest_checkouts g
        WHERE e.order_id=o.id AND g.order_id=o.id AND e.status='queued' AND (o.state IN ('cancelled','expired') OR g.tracking_expires_at<=clock_timestamp())`);
      // One durable claim across workers; token never persisted in plaintext.
      const token=randomBytes(32).toString('base64url');
      const [order]:EmailOrder[]=await this.db.query(`WITH candidate AS (
        SELECT e.order_id FROM commerce_guest_order_emails e JOIN commerce_orders o ON o.id=e.order_id JOIN commerce_guest_checkouts g ON g.order_id=e.order_id
        WHERE e.status='queued' AND e.next_attempt_at<=clock_timestamp() AND e.attempts<4 AND g.tracking_expires_at>clock_timestamp()
          AND o.state IN ('confirmed','fulfilled') AND (o.payment_method='cod' OR o.payment_status='paid')
          AND o.customer_email IS NOT NULL ORDER BY e.next_attempt_at,e.order_id LIMIT 1 FOR UPDATE OF e SKIP LOCKED
      ), claim AS (
        UPDATE commerce_guest_order_emails e SET status='sending',attempts=e.attempts+1,recovery_hash=$1,updated_at=clock_timestamp()
          FROM candidate c WHERE e.order_id=c.order_id RETURNING e.order_id,e.locale,e.attempts
      ) SELECT c.*,o.customer_email,o.payment_method,o.subtotal_minor,o.shipping_minor,o.discount_minor,o.total_minor,g.public_lines,g.tracking_expires_at
        FROM claim c JOIN commerce_orders o ON o.id=c.order_id JOIN commerce_guest_checkouts g ON g.order_id=c.order_id`,[hash(token)]);
      if(!order)return;
      const link=config.origin+'/track-order.html#'+order.locale+'.'+token;
      const {status,code,messageId}=await sendOrderEmail(config.key,orderEmail(order,link,config.sender),order.attempts);
      await this.db.query(`UPDATE commerce_guest_order_emails SET status=$2,failure_code=NULLIF($3,''),provider_message_id=$4,
        recovery_hash=CASE WHEN $2 IN ('queued','failed') THEN NULL ELSE recovery_hash END,
        next_attempt_at=clock_timestamp()+interval '5 minutes',updated_at=clock_timestamp() WHERE order_id=$1 AND status='sending'`,
        [order.order_id,status,code,messageId]);
    }catch{this.logger.warn('Order email worker could not complete its database operation');}
    finally{this.running=false;}
  }
}
