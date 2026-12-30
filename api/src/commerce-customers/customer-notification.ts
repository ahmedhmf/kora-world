import { Injectable,Logger,OnModuleDestroy,OnModuleInit } from '@nestjs/common';
import { DataSource } from 'typeorm';
import { accountMailConfig,newToken,tokenHash } from './customer-policy';
import {sendOrderEmail} from '../storefront/order-confirmation-email';
const escape=(s:string)=>s.replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]!));
export function accountEmail(to:string,sender:string,kind:'register'|'reset',locale:'en'|'ar',link:string){
 const ar=locale==='ar',subject=kind==='register'?(ar?'أكد بريدك الإلكتروني لدى كورا':'Verify your KORA email'):(ar?'إعادة تعيين كلمة مرور كورا':'Reset your KORA password');
 const detail=ar?'الرابط صالح لمدة 30 دقيقة ولمرة واحدة. إذا لم تطلب ذلك، تجاهل هذه الرسالة.':'This single-use link expires in 30 minutes. If you did not request it, ignore this email.';
 const action=ar?'متابعة إلى حساب كورا':'Continue to your KORA account';
 return {sender:{name:'KORA',email:sender},to:[{email:to}],subject,textContent:[subject,detail,link].join('\n'),htmlContent:`<html lang="${locale}" dir="${ar?'rtl':'ltr'}"><body style="font:16px Arial;color:#142536;max-width:560px;margin:32px auto;padding:16px"><h1 style="background:#102030;color:white;padding:20px">KORA<span style="color:#ed1c24">®</span></h1><h2>${escape(subject)}</h2><p>${escape(detail)}</p><a style="display:inline-block;background:#d71920;color:white;padding:15px;text-decoration:none" href="${escape(link)}">${action}</a></body></html>`};
}
@Injectable()
export class CustomerNotification implements OnModuleInit,OnModuleDestroy{
 private timer?:ReturnType<typeof setInterval>;private busy=false;private logger=new Logger(CustomerNotification.name);
 constructor(private db:DataSource){}
 onModuleInit(){this.timer=setInterval(()=>void this.tick(),5000);this.timer.unref();}
 onModuleDestroy(){clearInterval(this.timer);}
 async tick(){const cfg=accountMailConfig();if(!cfg||this.busy)return;this.busy=true;
  try{
   await this.db.query("UPDATE commerce_customer_challenges SET status='review' WHERE status='sending' AND updated_at<clock_timestamp()-interval '2 minutes'");
   await this.db.query("UPDATE commerce_customer_challenges SET status='cancelled' WHERE status='queued' AND created_at<clock_timestamp()-interval '10 minutes'");
   await this.db.query("DELETE FROM commerce_customer_challenges WHERE created_at<clock_timestamp()-interval '7 days'");
   await this.db.query("DELETE FROM commerce_customer_sessions WHERE expires_at<=clock_timestamp()");
   await this.db.query("DELETE FROM commerce_customer_login_limits WHERE window_started_at<clock_timestamp()-interval '1 day'");
   const token=newToken();const [job]=await this.db.query(`WITH candidate AS (SELECT id FROM commerce_customer_challenges WHERE status='queued' ORDER BY created_at LIMIT 1 FOR UPDATE SKIP LOCKED), claimed AS (
    UPDATE commerce_customer_challenges c SET status='sending',token_hash=$1,expires_at=clock_timestamp()+interval '30 minutes',updated_at=clock_timestamp() FROM candidate WHERE c.id=candidate.id RETURNING c.id,c.email,c.kind,c.locale) SELECT * FROM claimed`,[tokenHash(token)]);
   const j=job;if(!j)return;
   const link=cfg.origin+'/account-link.html#'+j.kind+'.'+j.locale+'.'+token;
   const result=await sendOrderEmail(cfg.key,accountEmail(j.email,cfg.sender,j.kind,j.locale,link),4);
   await this.db.query("UPDATE commerce_customer_challenges SET status=$2::varchar,token_hash=CASE WHEN $2::varchar='failed' THEN NULL ELSE token_hash END,updated_at=clock_timestamp() WHERE id=$1 AND status='sending'",[j.id,result.status]);
  }catch{this.logger.warn('Account email worker failed; review configuration');}finally{this.busy=false;}
 }
}
