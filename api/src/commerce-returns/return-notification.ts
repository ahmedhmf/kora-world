import {Injectable,Logger,OnModuleInit,OnModuleDestroy} from '@nestjs/common';
import {DataSource,EntityManager} from 'typeorm';
import {createHash,randomBytes} from 'node:crypto';
import {confirmationConfig,sendOrderEmail} from '../storefront/order-confirmation-email';
export async function returnEvent(m:EntityManager,id:string,event:string,actor:number|null,staffNote:string|null=null,message:string|null=null){
 await m.query('INSERT INTO commerce_return_events(case_id,action,actor_id,staff_note,customer_message) VALUES($1,$2,$3,$4,$5)',[id,event,actor,staffNote,message]);
 if(process.env.COMMERCE_RETURN_EMAIL_ENABLED==='true')await m.query(`INSERT INTO commerce_return_emails(case_id,event)
 SELECT r.id,$2 FROM commerce_return_cases r JOIN commerce_orders o ON o.id=r.order_id JOIN commerce_guest_checkouts g ON g.order_id=o.id
 WHERE r.id=$1 AND o.customer_email IS NOT NULL AND g.tracking_expires_at>clock_timestamp() ON CONFLICT DO NOTHING`,[id,event]);
}
const copy:Record<string,[string,string]>={requested:['Return request received','تم استلام طلب الإرجاع'],approved:['Return request approved','تمت الموافقة على طلب الإرجاع'],rejected:['Return request reviewed','تمت مراجعة طلب الإرجاع'],inspected:['Returned items inspected','تم فحص المنتجات المرتجعة'],completed:['Return case completed','تم إكمال طلب الإرجاع']};
export function returnEmail(locale:string,event:string,orderId:number,recipient:string,sender:string,link:string){
 const ar=locale==='ar',subject=(copy[event]?.[ar?1:0]??'KORA')+' · KORA-'+String(orderId).padStart(7,'0');
 const body=ar?'راجع حالة طلب الإرجاع أو الاستبدال من خلال رابط طلبك الخاص. لا يعني تحديث الحالة أن الأموال قد تم تحويلها.':'Review the status of your return or exchange through your private order link. A status update does not itself transfer money.';
 const esc=(s:string)=>s.replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]!));
 return {sender:{name:'KORA',email:sender},to:[{email:recipient}],subject,textContent:[subject,body,link].join('\n'),htmlContent:`<html lang="${ar?'ar':'en'}" dir="${ar?'rtl':'ltr'}"><body style="font:16px Arial;color:#111;max-width:560px;margin:24px auto"><h1 style="background:#111;color:#fff;padding:20px">KORA<span style="color:#ff0006">®</span></h1><h2>${esc(subject)}</h2><p>${esc(body)}</p><a style="display:inline-block;background:#d90006;color:#fff;padding:14px" href="${esc(link)}">${ar?'عرض الطلب':'View order'}</a></body></html>`};
}
@Injectable()
export class ReturnNotification implements OnModuleInit,OnModuleDestroy{
 private timer?:ReturnType<typeof setInterval>;private running=false;private logger=new Logger(ReturnNotification.name);
 constructor(private db:DataSource){}
 onModuleInit(){this.timer=setInterval(()=>void this.tick(),15000);this.timer.unref();}
 onModuleDestroy(){clearInterval(this.timer);}
 async tick(){
  const cfg=confirmationConfig();if(!cfg||process.env.COMMERCE_RETURN_EMAIL_ENABLED!=='true'||this.running)return;
  this.running=true;
  try{
   await this.db.query("UPDATE commerce_return_emails SET status='review',failure_code='uncertain' WHERE status='sending' AND updated_at<clock_timestamp()-interval '2 minutes'");
   await this.db.query(`UPDATE commerce_return_emails e SET status='cancelled' FROM commerce_return_cases r JOIN commerce_guest_checkouts g ON g.order_id=r.order_id WHERE e.case_id=r.id AND e.status='queued' AND (e.event<>r.status OR g.tracking_expires_at<=clock_timestamp())`);
   const token=randomBytes(32).toString('base64url');
   const [job]=await this.db.query(`WITH candidate AS (SELECT e.case_id,e.event FROM commerce_return_emails e JOIN commerce_return_cases r ON r.id=e.case_id JOIN commerce_guest_checkouts g ON g.order_id=r.order_id JOIN commerce_orders o ON o.id=r.order_id WHERE e.status='queued' AND e.attempts<4 AND e.next_attempt_at<=clock_timestamp() AND e.event=r.status AND g.tracking_expires_at>clock_timestamp() AND o.customer_email IS NOT NULL ORDER BY e.next_attempt_at LIMIT 1 FOR UPDATE OF e SKIP LOCKED), claim AS (UPDATE commerce_return_emails e SET status='sending',attempts=attempts+1,recovery_hash=$1,updated_at=clock_timestamp() FROM candidate c WHERE e.case_id=c.case_id AND e.event=c.event RETURNING e.*) SELECT c.*,r.order_id,r.locale,o.customer_email FROM claim c JOIN commerce_return_cases r ON r.id=c.case_id JOIN commerce_orders o ON o.id=r.order_id`,[createHash('sha256').update(token).digest('hex')]);
   if(!job)return;
   const result=await sendOrderEmail(cfg.key,returnEmail(job.locale,job.event,job.order_id,job.customer_email,cfg.sender,cfg.origin+'/track-order.html#'+job.locale+'.'+token),job.attempts);
   await this.db.query(`UPDATE commerce_return_emails SET status=$3::varchar,failure_code=NULLIF($4::varchar,''),provider_message_id=$5,recovery_hash=CASE WHEN $3::varchar IN ('queued','failed') THEN NULL ELSE recovery_hash END,next_attempt_at=clock_timestamp()+interval '5 minutes',updated_at=clock_timestamp() WHERE case_id=$1 AND event=$2`,[job.case_id,job.event,result.status,result.code,result.messageId]);
  }catch{this.logger.warn('Return notification worker could not complete its operation');}finally{this.running=false;}
 }
}
