import { Component, DestroyRef, computed, inject, OnInit, signal } from '@angular/core';
import { DatePipe, DecimalPipe } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { RouterLink } from '@angular/router';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { finalize, Subscription } from 'rxjs';
import { ApiService } from '../../core/services/api.service';
import { AuthService } from '../../core/services/auth.service';
import { AnalyticsFilters, AnalyticsReport, AnalyticsCosts, AnalyticsCostInput, CostProduct } from '../../core/models/commerce-analytics.model';

function cairoToday(){const parts=new Intl.DateTimeFormat('en-CA',{timeZone:'Africa/Cairo',year:'numeric',month:'2-digit',day:'2-digit'}).formatToParts(new Date());return ['year','month','day'].map(k=>parts.find(p=>p.type===k)!.value).join('-');}
function previousDate(today:string,n:number){return new Date(Date.parse(today+'T00:00:00Z')-n*86400000).toISOString().slice(0,10);}
export function majorToMinor(v:number|null){if(v===null)return null;const n=Math.round(v*100);if(!Number.isFinite(v)||n<0||n>2147483647||Math.abs(n-v*100)>0.00001)throw new Error('Enter a non-negative EGP amount with up to two decimals.');return n;}
type Tab='overview'|'products'|'finance'|'returns'|'inventory';
@Component({
  selector:'app-commerce-analytics',standalone:true,imports:[FormsModule,RouterLink,DecimalPipe,DatePipe],
  templateUrl:'./analytics.component.html',styleUrl:'./analytics.component.css',
})
export class AnalyticsComponent implements OnInit{
  private readonly api=inject(ApiService);private readonly destroy=inject(DestroyRef);private readonly auth=inject(AuthService);
  readonly admin=computed(()=>this.auth.currentUser()?.role==='admin');
  readonly today=cairoToday();filters:AnalyticsFilters={from:previousDate(this.today,29),to:this.today,granularity:'day',payment:'',governorate:'',lowStock:'5'};
  private applied:AnalyticsFilters|null=null;private request?:Subscription;
  readonly data=signal<AnalyticsReport|null>(null);readonly loading=signal(false);readonly exporting=signal(false);readonly error=signal('');
  readonly tab=signal<Tab>('overview');
  readonly tabs:{key:Tab;label:string}[]=[{key:'overview',label:'Sales overview'},{key:'products',label:'Products & regions'},{key:'finance',label:'Payments & costs'},{key:'returns',label:'Returns & promotions'},{key:'inventory',label:'Inventory'}];
  readonly basis=signal<'cohort'|'cash'>('cohort');readonly trendMax=computed(()=>Math.max(1,...(this.data()?.trend??[]).flatMap(t=>this.basis()==='cohort'?[t.capturedMinor,t.refundedMinor]:[t.cashCapturedMinor,t.cashRefundedMinor])));
  readonly chart=computed(()=>{const t=this.data()?.trend??[];if(t.length<=31)return t;return t.slice(-31);});
  readonly query=signal('');readonly stockFilter=signal('all');readonly productSort=signal('revenue');readonly page=signal(0);
  readonly filteredProducts=computed(()=>{const q=this.query().trim().toLowerCase();const found=(this.data()?.products??[]).filter(p=>(p.name+' '+p.article+' '+(p.size??'')+' '+(p.color??'')).toLowerCase().includes(q));return this.productSort()==='units'?[...found].sort((a,b)=>b.shippedUnits-a.shippedUnits):found;});
  readonly filteredStock=computed(()=>{const q=this.query().trim().toLowerCase(),filter=this.stockFilter();return (this.data()?.inventory.items??[]).filter(p=>(filter==='all'||p.status===filter)&&(p.name+' '+p.article+' '+(p.size??'')+' '+(p.color??'')).toLowerCase().includes(q));});
  readonly costsOpen=signal(false);readonly costs=signal<AnalyticsCosts|null>(null);readonly costBusy=signal(false);readonly costError=signal('');readonly costSearch=signal('');readonly costPage=signal(0);
  readonly filteredCosts=computed(()=>{const q=this.costSearch().trim().toLowerCase();return (this.costs()?.products??[]).filter(p=>(p.name+' '+p.article+' '+(p.size??'')+' '+(p.color??'')).toLowerCase().includes(q));});
  packaging:number|null=null;shipping:number|null=null;readonly editingCost=signal<CostProduct|null>(null);unitCost:number|null=null;sourceNote='';
  ngOnInit(){this.load();}
  preset(days:number){this.filters={...this.filters,from:previousDate(this.today,days-1),to:this.today,granularity:days<=31?'day':'week'};this.load();}
  yearToDate(){this.filters={...this.filters,from:this.today.slice(0,4)+'-01-01',to:this.today,granularity:'month'};this.load();}
  selectTab(t:Tab){this.tab.set(t);this.query.set('');this.page.set(0);}
  setSearch(v:string){this.query.set(v);this.page.set(0);}
  load(){
    if(!this.filters.from||!this.filters.to||this.filters.from>this.filters.to){this.error.set('Select a valid date range.');return;}
    this.request?.unsubscribe();this.loading.set(true);this.error.set('');this.page.set(0);
    const requested={...this.filters};this.request=this.api.getCommerceAnalytics(requested).pipe(takeUntilDestroyed(this.destroy)).subscribe({
      next:r=>{this.applied=requested;this.data.set(r);this.loading.set(false);},
      error:e=>{this.error.set(typeof e.error?.message==='string'?e.error.message:'Could not load analytics. Try again.');this.loading.set(false);}
    });
  }
  export(){
    if(!this.applied||this.exporting()||this.loading())return;
    const f={...this.applied};this.exporting.set(true);this.error.set('');
    this.api.exportCommerceAnalytics(f).pipe(takeUntilDestroyed(this.destroy),finalize(()=>this.exporting.set(false))).subscribe({
      next:blob=>{const url=URL.createObjectURL(blob),a=document.createElement('a');a.href=url;a.download='KORA-Commerce-'+f.from+'-'+f.to+'.xlsx';a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);},
      error:()=>this.error.set('Excel export failed. Try a shorter date range.')
    });
  }
  money(n:number|null){return n===null?'—':new Intl.NumberFormat('en-EG',{style:'currency',currency:'EGP',currencyDisplay:'code',maximumFractionDigits:2}).format(n/100);}
  bar(v:number){return Math.max(0,Math.min(100,v/this.trendMax()*100));}
  openCosts(){if(!this.admin())return;this.costsOpen.set(true);this.reloadCosts();}
  reloadCosts(){this.costBusy.set(true);this.costError.set('');this.costs.set(null);this.api.getCommerceAnalyticsCosts().pipe(takeUntilDestroyed(this.destroy),finalize(()=>this.costBusy.set(false))).subscribe({next:c=>this.updateCosts(c),error:()=>this.costError.set('Could not load cost assumptions.')});}
  private updateCosts(c:AnalyticsCosts){this.costs.set(c);this.packaging=c.packagingMinor===null?null:c.packagingMinor/100;this.shipping=c.shippingMinor===null?null:c.shippingMinor/100;this.editingCost.set(null);}
  editCost(p:CostProduct){this.editingCost.set(p);this.unitCost=p.amountMinor===null?null:p.amountMinor/100;this.sourceNote=p.sourceNote??'';this.costError.set('');}
  saveDefaults(){const c=this.costs();if(!c)return;try{this.saveCost({kind:'defaults',revision:c.revision,packagingMinor:majorToMinor(this.packaging),shippingMinor:majorToMinor(this.shipping)});}catch(e){this.costError.set((e as Error).message);}}
  saveSku(){const c=this.costs(),p=this.editingCost();if(!c||!p)return;try{const amountMinor=majorToMinor(this.unitCost);if(amountMinor!==null&&!this.sourceNote.trim())throw new Error('Provide the cost source.');this.saveCost({kind:'sku',revision:c.revision,productId:p.productId,amountMinor,sourceNote:this.sourceNote});}catch(e){this.costError.set((e as Error).message);}}
  private saveCost(input:AnalyticsCostInput){if(this.costBusy())return;this.costBusy.set(true);this.costError.set('');
    this.api.saveCommerceAnalyticsCosts(input).pipe(takeUntilDestroyed(this.destroy),finalize(()=>this.costBusy.set(false))).subscribe({next:c=>{this.updateCosts(c);this.load();},error:e=>this.costError.set(typeof e.error?.message==='string'?e.error.message:'Could not save cost assumptions. Reload settings before retrying.')});
  }
}
