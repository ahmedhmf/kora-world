import { CommonModule } from '@angular/common';
import { HttpClient } from '@angular/common/http';
import { Component,DestroyRef,inject,signal,computed } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { AuthService } from '../../core/services/auth.service';
import { CampaignApiService } from './campaign-api.service';
import { CampaignPage } from './campaign.model';

import { Row,affiliateTotals } from './affiliate.model';
interface Sale {id:number;orderNumber:string;createdAt:string;state:string;paymentStatus:string;shipmentStatus:string|null;revenueMinor:number;discountMinor:number;commissionMinor:number;directCostMinor:number|null;earned:boolean}
interface SalesPage {items:Sale[];nextBefore:number|null}
@Component({selector:'app-affiliates',standalone:true,imports:[CommonModule,FormsModule],templateUrl:'./affiliate.component.html',
 styles:[`.field{display:flex;flex-direction:column;gap:.35rem;color:#d4d4d8;font-size:.875rem}.control{background:#18181b;color:white;border:1px solid #52525b;border-radius:.5rem;padding:.6rem;min-width:0;width:100%}.btn{border:1px solid #52525b;border-radius:.5rem;padding:.5rem .85rem;color:white;font-size:.875rem}button:disabled{opacity:.5}`]})
export class AffiliateComponent{
 private readonly http=inject(HttpClient);private readonly api=inject(CampaignApiService);private readonly auth=inject(AuthService);private readonly destroy=inject(DestroyRef);
 private readonly url=(['localhost','127.0.0.1'].includes(window.location.hostname)?'http://localhost:3000':'/api')+'/marketing/affiliates';
 readonly admin=this.auth.currentUser()?.role==='admin';
 readonly campaigns=signal<CampaignPage|null>(null);readonly campaign=signal<number|null>(null);readonly rows=signal<Row[]>([]);readonly totals=computed(()=>affiliateTotals(this.rows()));
 readonly sales=signal<SalesPage|null>(null);readonly selected=signal<Row|null>(null);readonly form=signal<{participantId:number;code:string;discount:number;commission:number;enabled:boolean;revision?:number}|null>(null);
 readonly editCost=signal<{id:number;egp:number|null}|null>(null);readonly busy=signal(false);readonly error=signal('');readonly notice=signal('');
 constructor(){this.loadCampaigns(0);}
 loadCampaigns(offset:number){this.api.list({offset:String(offset),limit:'25'}).pipe(takeUntilDestroyed(this.destroy)).subscribe({next:p=>this.campaigns.set(p),error:e=>this.fail(e)});}
 open(id:number){if(this.busy())return;this.campaign.set(id);this.selected.set(null);this.sales.set(null);this.form.set(null);this.editCost.set(null);this.rows.set([]);this.busy.set(true);this.error.set('');
  this.http.get<Row[]>(this.url+'/'+id).pipe(takeUntilDestroyed(this.destroy)).subscribe({next:r=>{this.rows.set(r);this.busy.set(false);},error:e=>this.fail(e)});}
 start(r:Row){this.form.set({participantId:r.participantId,code:r.code??'',discount:(r.discountBps??0)/100,commission:(r.commissionBps??0)/100,enabled:r.enabled??false,...(r.revision===null?{}:{revision:r.revision})});}
 save(){const f=this.form(),id=this.campaign();if(!f||id===null||this.busy())return;
  const discountBps=Math.round(f.discount*100),commissionBps=Math.round(f.commission*100);
  if(!Number.isFinite(f.discount)||!Number.isFinite(f.commission)||Math.abs(discountBps-f.discount*100)>0.00001||Math.abs(commissionBps-f.commission*100)>0.00001){this.error.set('Rates require up to two decimals.');return;}
  this.busy.set(true);this.error.set('');
  this.http.put<Row[]>(this.url+'/'+id+'/code',{participantId:f.participantId,code:f.code.trim().toUpperCase(),discountBps,commissionBps,enabled:f.enabled,revision:f.revision}).pipe(takeUntilDestroyed(this.destroy)).subscribe({next:r=>{this.rows.set(r);this.form.set(null);this.busy.set(false);},error:e=>this.fail(e)});}
 link(code:string){return 'https://korafc.com/shop?ref='+encodeURIComponent(code);}
 async copy(code:string){try{await navigator.clipboard.writeText(this.link(code));this.notice.set('Referral link copied.');}catch{this.notice.set('Copy the link manually.');}}
 showOrders(r:Row,before?:number){if(!r.id||this.busy())return;this.selected.set(r);this.editCost.set(null);this.busy.set(true);this.error.set('');
  this.http.get<SalesPage>(this.url+'/'+this.campaign()+'/'+r.id+'/orders',{params:before?{before:String(before)}:{}}).pipe(takeUntilDestroyed(this.destroy)).subscribe({next:p=>{this.sales.set(p);this.busy.set(false);},error:e=>this.fail(e)});}
 cost(s:Sale){this.editCost.set({id:s.id,egp:s.directCostMinor===null?null:s.directCostMinor/100});}
 saveCost(){const f=this.editCost();if(!f||this.busy())return;
  const minor=f.egp===null?null:Math.round(f.egp*100);
  if(f.egp!==null&&(!Number.isFinite(f.egp)||f.egp<0||minor!>2147483647||Math.abs(minor!-f.egp*100)>0.00001)){this.error.set('Enter valid EGP cost.');return;}
  this.busy.set(true);this.error.set('');
  this.http.put<Row[]>(this.url+'/'+this.campaign()+'/orders/'+f.id+'/cost',{directCostMinor:minor}).pipe(takeUntilDestroyed(this.destroy)).subscribe({next:r=>{this.rows.set(r);this.editCost.set(null);this.sales.update(p=>p?{...p,items:p.items.map(s=>s.id===f.id?{...s,directCostMinor:minor}:s)}:null);this.busy.set(false);},error:e=>this.fail(e)});}
 private fail(e:any){this.busy.set(false);this.error.set(typeof e?.error?.message==='string'?e.error.message:'Request could not be completed.');}
}
