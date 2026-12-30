import {Component,inject,signal} from '@angular/core';
import {CommonModule} from '@angular/common';
import {FormsModule} from '@angular/forms';
import {RouterLink,ActivatedRoute} from '@angular/router';
import {firstValueFrom,timeout} from 'rxjs';
import {ApiService} from '../../core/services/api.service';
import {SupportDetail,SupportRow,SupportStats} from '../../core/models/commerce-support.model';
@Component({selector:'app-commerce-support',imports:[CommonModule,FormsModule,RouterLink],templateUrl:'./support.component.html',styleUrl:'./support.component.css'})
export class SupportComponent{
 private api=inject(ApiService);private route=inject(ActivatedRoute);
 readonly stats=signal<SupportStats|null>(null);readonly list=signal<SupportRow[]>([]);readonly detail=signal<SupportDetail|null>(null);readonly staff=signal<{id:number;name:string}[]>([]);readonly next=signal<number|null>(null);readonly busy=signal(false);readonly error=signal('');
 readonly statuses=['open','in_progress','waiting_customer','resolved','closed'];readonly priorities=['low','normal','high','urgent'];readonly categories=['general','order','shipping','return','warranty','product'];
 search=this.route.snapshot.queryParamMap.get('search')??'';filterStatus='';filterPriority='';filterCategory='';private applied:Record<string,string>={};
 status='open';priority='normal';assigned:number|null=null;message='';kind:'staff'|'note'='staff';template='acknowledge';
 constructor(){void this.load();}
 label(v:string|null){return v?.replace(/_/g,' ')??'—';}
 async run(fn:()=>Promise<unknown>){if(this.busy())return;this.busy.set(true);this.error.set('');try{await fn();}catch(e:any){this.error.set(e?.status===409?'Ticket changed or action unavailable. Refresh before retrying.':'Unable to complete the request. Try again.');}finally{this.busy.set(false);}}
 private async fetch(offset:number){if(!offset)this.applied={search:this.search.trim(),...(this.filterStatus?{status:this.filterStatus}:{}),...(this.filterPriority?{priority:this.filterPriority}:{}),...(this.filterCategory?{category:this.filterCategory}:{})};
 const [r,s,u]=await Promise.all([firstValueFrom(this.api.getSupportTickets({...this.applied,offset}).pipe(timeout(15000))),firstValueFrom(this.api.getSupportStats().pipe(timeout(15000))),firstValueFrom(this.api.getSupportStaff().pipe(timeout(15000)))]);
 this.list.set(offset?[...this.list(),...r.items]:r.items);this.next.set(r.nextOffset);this.stats.set(s);this.staff.set(u);}
 load(offset=0){return this.run(()=>this.fetch(offset));}
 private apply(d:SupportDetail){this.detail.set(d);this.status=d.status;this.priority=d.priority;this.assigned=d.assignedTo;this.message='';this.kind=d.verifiedAt?'staff':'note';}
 open(id:string){return this.run(async()=>this.apply(await firstValueFrom(this.api.getSupportTicket(id).pipe(timeout(15000)))));}
 save(){const d=this.detail();if(!d)return;return this.run(async()=>{const r=await firstValueFrom(this.api.updateSupportTicket(d.id,{revision:d.revision,...(d.verifiedAt?{status:this.status}:{}),priority:this.priority,assignedTo:this.assigned,...(this.message.trim()?{message:this.message,kind:this.kind}:{})}).pipe(timeout(15000)));this.apply(r);await this.fetch(0);});}
 resend(){const d=this.detail();if(!d||!confirm('Send a new verification email? The previous private link may become invalid.'))return;return this.run(async()=>this.apply(await firstValueFrom(this.api.resendSupportVerification(d.id).pipe(timeout(15000)))));}
 whatsapp(d:SupportDetail){if(!d.phone||!/^\+201[0125]\d{8}$/.test(d.phone)||!d.verifiedAt)return null;
 const ar=d.locale==='ar';const msgs:Record<string,string>={acknowledge:ar?'مرحباً، معك فريق دعم كورا بخصوص طلب الدعم ':'Hello, this is KORA Support regarding your request ',details:ar?'مرحباً، نحتاج إلى بعض التفاصيل الإضافية بشأن طلب الدعم ':'Hello, we need a few more details regarding support request ',resolved:ar?'مرحباً، نود متابعة حالة طلب الدعم ':'Hello, we would like to follow up on support request '};
 return 'https://wa.me/'+d.phone.slice(1)+'?text='+encodeURIComponent(msgs[this.template]+d.reference+'.');}
}
