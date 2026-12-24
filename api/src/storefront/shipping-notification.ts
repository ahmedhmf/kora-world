import {createHash,randomBytes} from 'node:crypto';
import {Injectable,Logger,OnModuleInit,OnModuleDestroy} from '@nestjs/common';
import {DataSource,EntityManager} from 'typeorm';
import {confirmationConfig,sendOrderEmail} from './order-confirmation-email';

export const shippingEvents=['packed','dispatched','out_for_delivery','delivered','failed','returned','cancelled'] as const;
export type ShippingEvent=typeof shippingEvents[number];
const actionEvents:Record<string,ShippingEvent>={pack:'packed',dispatch:'dispatched','out-for-delivery':'out_for_delivery',deliver:'delivered',fail:'failed',return:'returned',cancel:'cancelled','refund-cancel':'cancelled'};
export function shippingEmailEnabled(env=process.env){return env.COMMERCE_SHIPPING_EMAIL_ENABLED==='true'&&env.COMMERCE_ORDER_EMAIL_ENABLED==='true';}

// Executed only after a real state transition, within the same order transaction.
export async function queueShippingEmail(m:EntityManager,id:number,action:string){
  const event=actionEvents[action];
  if(!event||!shippingEmailEnabled())return;
  await m.query(`INSERT INTO commerce_guest_shipping_emails(order_id,event)
    SELECT e.order_id,$2 FROM commerce_guest_order_emails e JOIN commerce_orders o ON o.id=e.order_id
    JOIN commerce_guest_checkouts g ON g.order_id=e.order_id
    WHERE e.order_id=$1 AND o.customer_email IS NOT NULL AND g.tracking_expires_at>clock_timestamp()
    ON CONFLICT(order_id,event) DO NOTHING`,[id,event]);
}
type ShippingJob={order_id:number;event:ShippingEvent;locale:'en'|'ar';customer_email:string;courier:string|null;tracking_number:string|null;attempts:number;tracking_expires_at:Date|string};
const copy:Record<ShippingEvent,[string,string,string,string]>={
  packed:['Order packed','تم تجهيز الطلب','Your order is packed and ready for dispatch.','تم تجهيز طلبك وهو جاهز للشحن.'],
  dispatched:['Order shipped','تم شحن الطلب','Your order has been handed to the courier.','تم تسليم طلبك إلى شركة الشحن.'],
  out_for_delivery:['Out for delivery','الطلب في طريقه إليك','Your courier has reported that the order is out for delivery.','أفادت شركة الشحن بأن طلبك في طريقه إليك.'],
  delivered:['Order delivered','تم تسليم الطلب','Your order has been marked delivered. Thank you for choosing KORA.','تم تسجيل تسليم طلبك. شكراً لاختيارك كورا.'],
  failed:['Delivery unsuccessful','تعذر تسليم الطلب','The courier reported an unsuccessful delivery. Please contact KORA with your order number if you need help.','أفادت شركة الشحن بتعذر التسليم. تواصل مع كورا برقم الطلب إذا احتجت إلى مساعدة.'],
  returned:['Shipment returned','تم إرجاع الشحنة','Your shipment has been received back by KORA. This does not confirm a refund.','تم استلام الشحنة المرتجعة لدى كورا. هذا لا يعني تأكيد رد المبلغ.'],
  cancelled:['Order cancelled','تم إلغاء الطلب','Your order has been cancelled. Check your order for the latest payment status.','تم إلغاء طلبك. راجع طلبك لمعرفة آخر حالة للدفع.'],
};
const esc=(x:unknown)=>String(x??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]!));
export function shippingEmail(job:ShippingJob,link:string,sender:string){
  const ar=job.locale==='ar',t=(en:string,arabic:string)=>ar?arabic:en;
  const [en,arabic,descEn,descAr]=copy[job.event];
  const subject=t(en,arabic)+' · KORA-'+String(job.order_id).padStart(7,'0');
  const description=t(descEn,descAr);
  const fields: string[]=[];
  if(job.courier&&job.tracking_number&&['dispatched','out_for_delivery','delivered','failed','returned'].includes(job.event)){
    fields.push(t('Courier: ','شركة الشحن: ')+job.courier,t('Tracking number: ','رقم التتبع: ')+job.tracking_number);
  }
  const note=t('Keep this link private. It grants access to your order status and return requests until the original tracking period expires.','احتفظ بهذا الرابط الخاص. يتيح عرض حالة الطلب وطلبات الإرجاع حتى انتهاء فترة التتبع الأصلية.');
  const cta=t('Track your order','تتبع طلبك');
  return {sender:{name:'KORA',email:sender},to:[{email:job.customer_email}],subject,
    textContent:[subject,description,...fields,cta+': '+link,note].join('\n'),
    htmlContent:`<!doctype html><html lang="${ar?'ar':'en'}" dir="${ar?'rtl':'ltr'}"><body style="margin:0;background:#f4f4f4;color:#181818;font:16px Arial,sans-serif"><table role="presentation" width="100%" cellpadding="0" cellspacing="0"><tr><td align="center" style="padding:24px 12px"><table role="presentation" width="100%" style="max-width:560px;background:#fff" cellpadding="0" cellspacing="0"><tr><td style="background:#111;color:#fff;padding:22px;font-size:30px;font-weight:bold;letter-spacing:3px">KORA<span style="color:#ff0006">®</span></td></tr><tr><td style="padding:24px"><h1 style="font-size:23px">${esc(subject)}</h1><p>${esc(description)}</p>${fields.map(f=>'<p>'+esc(f)+'</p>').join('')}<p style="margin:28px 0"><a href="${esc(link)}" style="display:inline-block;background:#d90006;color:#fff;text-decoration:none;padding:14px 22px;font-weight:bold;border-radius:4px">${esc(cta)}</a></p><p style="font-size:12px;color:#555">${esc(note)}</p></td></tr></table></td></tr></table></body></html>`};
}

@Injectable()
export class ShippingNotification implements OnModuleInit,OnModuleDestroy {
  private timer?:ReturnType<typeof setInterval>;
  private running=false;
  private logger=new Logger(ShippingNotification.name);
  constructor(private readonly db:DataSource){}
  onModuleInit(){
    if(!shippingEmailEnabled()||!confirmationConfig())return;
    this.timer=setInterval(()=>void this.tick(),15000);
    this.timer.unref();
  }
  onModuleDestroy(){clearInterval(this.timer);}
  async tick(){
    const config=confirmationConfig();
    if(!shippingEmailEnabled()||!config||this.running)return;
    this.running=true;
    try{
      await this.db.query("UPDATE commerce_guest_shipping_emails SET status='review',failure_code='uncertain',updated_at=clock_timestamp() WHERE status='sending' AND updated_at<clock_timestamp()-interval '2 minutes'");
      // Never send an obsolete queued milestone after the order advances or expires.
      const current="CASE WHEN o.state='cancelled' THEN 'cancelled' ELSE s.status END";
      await this.db.query(`UPDATE commerce_guest_shipping_emails e SET status='cancelled',failure_code='superseded_or_expired',updated_at=clock_timestamp()
        FROM commerce_orders o JOIN commerce_guest_checkouts g ON g.order_id=o.id LEFT JOIN commerce_shipments s ON s.order_id=o.id
        WHERE e.order_id=o.id AND e.status='queued' AND (e.event IS DISTINCT FROM (${current}) OR g.tracking_expires_at<=clock_timestamp())`);
      const token=randomBytes(32).toString('base64url');
      const [job]:ShippingJob[]=await this.db.query(`WITH candidate AS (
        SELECT e.order_id,e.event FROM commerce_guest_shipping_emails e JOIN commerce_orders o ON o.id=e.order_id
        JOIN commerce_guest_checkouts g ON g.order_id=e.order_id LEFT JOIN commerce_shipments s ON s.order_id=e.order_id
        WHERE e.status='queued' AND e.attempts<4 AND e.next_attempt_at<=clock_timestamp()
        AND e.event=(${current}) AND g.tracking_expires_at>clock_timestamp() AND o.customer_email IS NOT NULL
        ORDER BY e.next_attempt_at,e.order_id LIMIT 1 FOR UPDATE OF e SKIP LOCKED
      ), claim AS (
        UPDATE commerce_guest_shipping_emails e SET status='sending',attempts=e.attempts+1,recovery_hash=$1,updated_at=clock_timestamp()
        FROM candidate c WHERE e.order_id=c.order_id AND e.event=c.event RETURNING e.order_id,e.event,e.attempts
      ) SELECT c.*,o.customer_email,ce.locale,s.courier,s.tracking_number,g.tracking_expires_at FROM claim c
        JOIN commerce_orders o ON o.id=c.order_id JOIN commerce_guest_order_emails ce ON ce.order_id=c.order_id
        JOIN commerce_guest_checkouts g ON g.order_id=c.order_id LEFT JOIN commerce_shipments s ON s.order_id=c.order_id`,
        [createHash('sha256').update(token).digest('hex')]);
      if(!job)return;
      const link=config.origin+'/track-order.html#'+job.locale+'.'+token;
      const {status,code,messageId}=await sendOrderEmail(config.key,shippingEmail(job,link,config.sender),job.attempts);
      await this.db.query(`UPDATE commerce_guest_shipping_emails SET status=$3,failure_code=NULLIF($4,''),provider_message_id=$5,
        recovery_hash=CASE WHEN $3 IN ('queued','failed') THEN NULL ELSE recovery_hash END,
        next_attempt_at=clock_timestamp()+interval '5 minutes',updated_at=clock_timestamp() WHERE order_id=$1 AND event=$2 AND status='sending'`,
        [job.order_id,job.event,status,code,messageId]);
    }catch{this.logger.warn('Shipping email worker could not complete its database operation');}
    finally{this.running=false;}
  }
}
