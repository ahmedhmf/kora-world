import {Component,computed,inject,signal} from '@angular/core';
import {HttpClient} from '@angular/common/http';
import {FormsModule} from '@angular/forms';
import {CurrencyPipe,DatePipe} from '@angular/common';
import {ActivatedRoute,RouterLink} from '@angular/router';
import {AuthService} from '../../core/services/auth.service';
type Kind='percent'|'fixed'|'free_shipping';
type Scope='all'|'category'|'listing'|'sku';
type Promotion={id:number;name:string;code:string|null;kind:Kind;value:number;scope:Scope;category:string|null;listingSlug:string|null;skuIds:number[];minSubtotalMinor:number;maxDiscountMinor:number|null;startsAt:string;endsAt:string;maxUses:number|null;perPhone:number|null;enabled:boolean;campaignId:number|null;campaignName:string|null;revision:number;redemptions:number;deliveredPaid:number;deliveredDiscountMinor:string;deliveredRevenueMinor:string};
type Form={id?:number;name:string;mode:'code'|'auto';code:string;kind:Kind;value:number|null;scope:Scope;category:string;listingSlug:string;skuIds:number[];minimum:number|null;cap:number|null;startsAt:string;endsAt:string;maxUses:number|null;perPhone:number|null;enabled:boolean;campaignId:number|null;revision:number};
type Options={products:{id:number;name:string;articleNumber:string}[];listings:{slug:string}[];campaigns:{id:number;name:string}[]};
const local=(iso:string)=>{const d=new Date(iso);return new Date(d.getTime()-d.getTimezoneOffset()*60000).toISOString().slice(0,16);};
const empty=():Form=>({name:'',mode:'code',code:'',kind:'percent',value:10,scope:'all',category:'football',listingSlug:'',skuIds:[],minimum:0,cap:null,startsAt:local(new Date().toISOString()),endsAt:local(new Date(Date.now()+7*86400000).toISOString()),maxUses:null,perPhone:null,enabled:false,campaignId:null,revision:0});
@Component({
 selector:'app-promotions',imports:[FormsModule,CurrencyPipe,DatePipe,RouterLink],
 templateUrl:'./promotions.component.html',
 styles:[`
   :host{display:block;color:#f4f4f5} .input{width:100%;margin-top:5px;border:1px solid #52525b;background:#09090b;border-radius:8px;padding:9px 11px;color:#fafafa;min-width:0} label{display:block;font-size:.85rem;color:#d4d4d8} button:disabled{opacity:.55;cursor:not-allowed} .metric{background:#18181b;border:1px solid #3f3f46;border-radius:12px;padding:14px} .stat{font-size:1.6rem;font-weight:600;overflow-wrap:anywhere} .pill{border-radius:999px;background:#27272a;padding:3px 9px;font-size:.75rem}
 `]
})
export class PromotionsComponent{
 private http=inject(HttpClient);private auth=inject(AuthService);
 private url=(['localhost','127.0.0.1'].includes(window.location.hostname)?'http://localhost:3000':'/api')+'/commerce-promotions';
 readonly admin=computed(()=>this.auth.currentUser()?.role==='admin');
 readonly rows=signal<Promotion[]>([]);readonly options=signal<Options>({products:[],listings:[],campaigns:[]});
 readonly loading=signal(false);readonly error=signal('');readonly filter=signal('');readonly editing=signal(false);readonly saving=signal(false);
 form=empty();
 readonly campaignFilter=signal<number|null>(null);
 readonly filtered=computed(()=>this.rows().filter(p=>(this.campaignFilter()===null||p.campaignId===this.campaignFilter())&&[p.name,p.code,p.campaignName].join(' ').toLowerCase().includes(this.filter().toLowerCase())));
 readonly totals=computed(()=>this.filtered().reduce((a,p)=>({uses:a.uses+p.redemptions,revenue:a.revenue+Number(p.deliveredRevenueMinor),discount:a.discount+Number(p.deliveredDiscountMinor)}),{uses:0,revenue:0,discount:0}));
 constructor(){const id=Number(inject(ActivatedRoute).snapshot.queryParamMap.get("campaignId"));if(Number.isInteger(id)&&id>0)this.campaignFilter.set(id);this.load();this.http.get<Options>(this.url+'/options').subscribe({next:o=>this.options.set(o),error:()=>this.error.set('Could not load promotion options.')});}
 load(){this.loading.set(true);this.error.set('');this.http.get<Promotion[]>(this.url).subscribe({next:r=>{this.rows.set(r);this.loading.set(false);},error:()=>{this.error.set('Could not load promotions.');this.loading.set(false);}});}
 create(){this.form=empty();this.editing.set(true);this.error.set('');}
 edit(p:Promotion){this.form={id:p.id,name:p.name,mode:p.code?'code':'auto',code:p.code??'',kind:p.kind,value:p.kind==='percent'?p.value/100:p.value/100,scope:p.scope,category:p.category??'football',listingSlug:p.listingSlug??'',skuIds:[...p.skuIds],minimum:p.minSubtotalMinor/100,cap:p.maxDiscountMinor===null?null:p.maxDiscountMinor/100,startsAt:local(p.startsAt),endsAt:local(p.endsAt),maxUses:p.maxUses,perPhone:p.perPhone,enabled:p.enabled,campaignId:p.campaignId,revision:p.revision};this.editing.set(true);this.error.set('');}
 amount(n:number|null){return n===null?null:Math.round(n*100);}
 save(){
  if(!this.admin()||this.saving())return;
  const f=this.form;this.error.set('');
  if(!f.name.trim()||f.mode==='code'&&!/^[A-Z0-9][A-Z0-9-]{2,23}$/.test(f.code.trim().toUpperCase())||!f.startsAt||!f.endsAt||new Date(f.endsAt)<=new Date(f.startsAt)||f.kind!=='free_shipping'&&(!f.value||f.value<=0)){this.error.set('Check name, code, value and promotion dates.');return;}
  const body={name:f.name,code:f.mode==='code'?f.code.trim().toUpperCase():null,kind:f.kind,value:f.kind==='free_shipping'?0:this.amount(f.value),scope:f.scope,category:f.category,listingSlug:f.listingSlug,skuIds:f.skuIds,minSubtotalMinor:this.amount(f.minimum??0),maxDiscountMinor:f.kind==='free_shipping'?null:this.amount(f.cap),startsAt:new Date(f.startsAt).toISOString(),endsAt:new Date(f.endsAt).toISOString(),maxUses:f.maxUses,perPhone:f.mode==='code'?f.perPhone:null,enabled:f.enabled,campaignId:f.campaignId,revision:f.revision};
  this.saving.set(true);
  const request=f.id?this.http.put(this.url+'/'+f.id,body):this.http.post(this.url,body);
  request.subscribe({next:()=>{this.saving.set(false);this.editing.set(false);this.load();},error:e=>{this.saving.set(false);this.error.set(typeof e.error?.message==='string'?e.error.message:'Could not save promotion.');}});
 }
 state(p:Promotion){return !p.enabled?'Disabled':Date.parse(p.endsAt)<=Date.now()?'Expired':Date.parse(p.startsAt)>Date.now()?'Scheduled':p.maxUses!==null&&p.redemptions>=p.maxUses?'Limit reached':'Active';}
}
