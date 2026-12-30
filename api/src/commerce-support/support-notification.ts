import {Injectable,Logger,OnModuleInit,OnModuleDestroy} from '@nestjs/common';
import {DataSource} from 'typeorm';
import {newToken,tokenHash} from '../commerce-customers/customer-policy';
import {sendOrderEmail} from '../storefront/order-confirmation-email';
import {reference,supportMail} from './support-policy';
export function supportEmail(to:string,sender:string,kind:string,lang:string,ref:string,link:string){
 const ar=lang==='ar',verify=kind==='verify';
 const subject=verify?(ar?'أكد طلب الدعم لدى كورا':'Confirm your KORA support request'):(ar?'تحديث طلب الدعم لدى كورا':'KORA support update');
 const detail=verify?(ar?'افتح الرابط لتأكيد بريدك ومتابعة طلبك. احتفظ بهذا الرابط الخاص. ينتهي بعد 90 يوماً.':'Open the private link to confirm your email and follow your request. Keep this link; it expires in 90 days.'):(ar?'تم تحديث طلب الدعم. سجل الدخول إلى حسابك أو افتح رابط الدعم الأصلي من بريدك.':'Your support request has an update. Sign in or reopen the original private support link from your email.');
 return {sender:{name:'KORA Support',email:sender},to:[{email:to}],subject:subject+' · '+ref,textContent:[subject,ref,detail,link].join('\n')};
}
@Injectable()
export class SupportNotification implements OnModuleInit,OnModuleDestroy{
 private timer?:ReturnType<typeof setInterval>;private busy=false;private logger=new Logger(SupportNotification.name);
 constructor(private db:DataSource){}
 onModuleInit(){this.timer=setInterval(()=>void this.tick(),5000);this.timer.unref();}
 onModuleDestroy(){clearInterval(this.timer);}
 async tick(){const cfg=supportMail();if(!cfg||this.busy)return;this.busy=true;try{
  await this.db.query("UPDATE commerce_support_emails SET status='review',updated_at=clock_timestamp() WHERE status='sending' AND updated_at<clock_timestamp()-interval '2 minutes'");
  const token=newToken();
  const job=await this.db.transaction(async m=>{
   const [j]=await m.query(`SELECT e.id,e.kind,t.id AS ticket_id,t.number,t.email,t.locale,t.customer_id,t.verified_at
    FROM commerce_support_emails e JOIN commerce_support_tickets t ON t.id=e.ticket_id WHERE e.status='queued' ORDER BY e.id LIMIT 1 FOR UPDATE OF e,t SKIP LOCKED`);
   if(!j)return null;
   if(j.kind==='verify'&&j.verified_at){await m.query("UPDATE commerce_support_emails SET status='cancelled',updated_at=clock_timestamp() WHERE id=$1",[j.id]);return null;}
   if(j.kind==='verify'){await m.query("UPDATE commerce_support_tickets SET guest_hash=$2,guest_expires_at=clock_timestamp()+interval '90 days' WHERE id=$1",[j.ticket_id,tokenHash(token)]);}
   else if(!j.verified_at){await m.query("UPDATE commerce_support_emails SET status='cancelled',updated_at=clock_timestamp() WHERE id=$1",[j.id]);return null;}
   await m.query("UPDATE commerce_support_emails SET status='sending',updated_at=clock_timestamp() WHERE id=$1",[j.id]);return j;
  });if(!job)return;
  const link=job.kind==='verify'?cfg.origin+'/support-link.html#'+job.locale+'.'+token:cfg.origin+'/support';
  const result=await sendOrderEmail(cfg.key,supportEmail(job.email,cfg.sender,job.kind,job.locale,reference(job.number),link),4);
  await this.db.query("UPDATE commerce_support_emails SET status=$2,updated_at=clock_timestamp() WHERE id=$1 AND status='sending'",[job.id,result.status]);
 }catch{this.logger.warn('Support email dispatch failed; review queue');}finally{this.busy=false;}}
}
