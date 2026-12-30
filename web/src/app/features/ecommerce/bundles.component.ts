import {Component,computed,inject,signal} from '@angular/core';
import {HttpClient} from '@angular/common/http';
import {FormsModule} from '@angular/forms';
import {CurrencyPipe} from '@angular/common';
import {forkJoin} from 'rxjs';
import {AuthService} from '../../core/services/auth.service';
type Item={listingId:number;productId:number;quantity:number};
type Bundle={id?:number;nameEn:string;nameAr:string;descriptionEn:string;descriptionAr:string;kind:'fixed_price'|'percent';value:number;enabled:boolean;revision:number;components:Item[];orders?:number;sets?:string;cancelled?:number;deliveredPaid?:number;deliveredDiscountMinor?:string};
type Related={sourceId:number;targetId:number;sortOrder:number;enabled:boolean;revision:number};
type Options={listings:{id:number;slug:string;state:string}[];products:{listingId:number;productId:number;name:string;articleNumber:string;slug:string}[]};
const fresh=():Bundle=>({nameEn:'',nameAr:'',descriptionEn:'',descriptionAr:'',kind:'percent',value:10,enabled:false,revision:0,components:[]});
const relatedFresh=():Related=>({sourceId:0,targetId:0,sortOrder:0,enabled:true,revision:0});
@Component({
 selector:'app-commerce-bundles',imports:[FormsModule,CurrencyPipe],
 template:`
 <header class="heading"><div><h1>Bundles & cross-selling</h1><p>Combine published variants into a single offer. Inventory remains allocated to the individual products.</p></div>@if(admin()){<button (click)="newBundle()">New bundle</button>}</header>
 @if(error()){<p role="alert" class="error">{{error()}}</p>}
 @if(loading()){<p role="status">Loading…</p>}
 @if(editing()){
 <form class="panel" (ngSubmit)="save()"><h2>{{form.id?'Edit bundle':'Create bundle'}}</h2>
 <div class="fields"><label>English name<input name="en" [(ngModel)]="form.nameEn" required maxlength="120"></label><label>Arabic name<input name="ar" dir="rtl" [(ngModel)]="form.nameAr" required maxlength="120"></label>
 <label>English description<textarea name="de" [(ngModel)]="form.descriptionEn" maxlength="500"></textarea></label><label>Arabic description<textarea name="da" dir="rtl" [(ngModel)]="form.descriptionAr" maxlength="500"></textarea></label>
 <label>Offer type<select name="kind" [(ngModel)]="form.kind"><option value="percent">Percentage off</option><option value="fixed_price">Fixed bundle price (EGP)</option></select></label><label>{{form.kind==='percent'?'Discount (%)':'Total bundle price (EGP)'}}<input type="number" name="value" [(ngModel)]="form.value" min="0.01" step="0.01" required></label></div>
 <h3>Components</h3><p>Select exact SKUs and quantities (2–20 units, up to 10 distinct SKUs).</p>
 <div class="component">@for(c of form.components;track $index){<div class="component"><select [name]="'sku'+$index" [ngModel]="skuKey(c)" (ngModelChange)="choose(c,$event)" required><option value="">Select variant</option>
 @for(p of options().products;track p.listingId+':'+p.productId){<option [value]="skuKey(p)">{{p.slug}} · {{p.name}} · {{p.articleNumber}}</option>}</select>
 <input aria-label="Quantity" type="number" min="1" max="20" [name]="'qty'+$index" [(ngModel)]="c.quantity" required><button type="button" class="secondary" (click)="form.components.splice($index,1)">Remove</button></div>}</div>
 <button type="button" class="secondary" [disabled]="form.components.length>=10" (click)="form.components.push({listingId:0,productId:0,quantity:1})">+ Add component</button>
 <label class="check"><input type="checkbox" name="enabled" [(ngModel)]="form.enabled"> Enable on storefront</label>
 <div class="actions"><button type="submit" [disabled]="saving()">Save bundle</button><button type="button" class="secondary" (click)="editing.set(false)">Cancel</button></div></form>}
 <section class="panel"><h2>Bundle performance</h2><p>Lifetime ordered sets include cancelled or unpaid orders. Delivered & paid discounts are gross before partial returns; not incremental revenue.</p>
 <div class="table"><table><thead><tr><th>Bundle</th><th>Status</th><th>Orders</th><th>Sets</th><th>Cancelled</th><th>Delivered & paid</th><th>Gross discounts</th><th></th></tr></thead><tbody>
 @for(b of rows();track b.id){<tr><td><strong>{{b.nameEn}}</strong><small>{{b.nameAr}} · {{b.kind==='percent'?(b.value/100)+'% off':(b.value/100)+' EGP'}}</small></td><td>{{b.enabled?'Enabled':'Disabled'}}</td><td>{{b.orders}}</td><td>{{b.sets}}</td><td>{{b.cancelled}}</td><td>{{b.deliveredPaid}}</td><td>{{minor(b.deliveredDiscountMinor)|currency:'EGP'}}</td><td>@if(admin()){<button class="secondary" (click)="edit(b)">Edit</button>}</td></tr>}@empty{<tr><td colspan="8">No bundles configured yet.</td></tr>}</tbody></table></div></section>
 <section class="panel"><h2>Related products</h2><p>Recommend in-stock products on product and cart pages. Relationships are directional.</p>
 @if(admin()){<form class="fields" (ngSubmit)="saveRelated()"><label>Source listing<select name="source" [(ngModel)]="relation.sourceId" [disabled]="relation.revision>0"><option [ngValue]="0">Select source</option>@for(l of options().listings;track l.id){<option [ngValue]="l.id">{{l.slug}} ({{l.state}})</option>}</select></label>
 <label>Recommended listing<select name="target" [(ngModel)]="relation.targetId" [disabled]="relation.revision>0"><option [ngValue]="0">Select target</option>@for(l of options().listings;track l.id){<option [ngValue]="l.id">{{l.slug}} ({{l.state}})</option>}</select></label>
 <label>Display priority (lowest first)<input type="number" name="sort" [(ngModel)]="relation.sortOrder" min="0" max="1000"></label><label class="check"><input type="checkbox" name="relatedEnabled" [(ngModel)]="relation.enabled"> Enabled</label><div class="actions"><button [disabled]="saving()">Save recommendation</button>@if(relation.revision){<button class="secondary" type="button" (click)="resetRelated()">Cancel</button>}</div></form>}
 <div class="table"><table><thead><tr><th>Source</th><th>Recommendation</th><th>Priority</th><th>Status</th><th></th></tr></thead><tbody>@for(r of related();track r.sourceId+':'+r.targetId){<tr><td>{{slug(r.sourceId)}}</td><td>{{slug(r.targetId)}}</td><td>{{r.sortOrder}}</td><td>{{r.enabled?'Enabled':'Disabled'}}</td><td>@if(admin()){<button class="secondary" (click)="relation={...r}">Edit</button>}</td></tr>}@empty{<tr><td colspan="5">No recommendations configured.</td></tr>}</tbody></table></div></section>
 `,
 styles:[`
 :host{display:block;color:#f4f4f5}.heading{display:flex;align-items:center;justify-content:space-between;gap:1rem;flex-wrap:wrap;margin-bottom:1.5rem}h1{font-size:1.6rem;font-weight:650}h2{font-size:1.15rem;font-weight:650;margin-bottom:.6rem}h3{margin-top:1rem;font-weight:600}p{color:#a1a1aa;font-size:.86rem;margin:.5rem 0 1rem}.panel{border:1px solid #3f3f46;border-radius:12px;padding:1.25rem;background:#18181b;margin-bottom:1rem}.fields{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,240px),1fr));gap:1rem}label{font-size:.85rem;color:#d4d4d8;display:block}input:not([type=checkbox]),textarea,select{display:block;width:100%;margin-top:.3rem;min-width:0;background:#09090b;border:1px solid #52525b;border-radius:6px;padding:.65rem;color:#fff}.component{display:flex;flex-direction:column;gap:.5rem;margin:.5rem 0}.component .component{display:grid;grid-template-columns:minmax(0,1fr) 80px auto;align-items:center}.check{display:flex;gap:.5rem;align-items:center;margin:1rem 0}.actions{display:flex;gap:.5rem;flex-wrap:wrap;margin-top:.75rem}button{background:#e11d48;color:white;border:0;border-radius:7px;padding:.65rem .9rem;font-weight:600;cursor:pointer}button.secondary{background:#27272a;border:1px solid #52525b}button:disabled{opacity:.5;cursor:not-allowed}.table{overflow-x:auto;margin-top:1rem}table{width:100%;border-collapse:collapse;white-space:nowrap}th,td{text-align:left;padding:.8rem;border-bottom:1px solid #3f3f46;font-size:.85rem}th{color:#a1a1aa}small{display:block;color:#a1a1aa}.error{color:#fda4af}@media(max-width:520px){.component .component{grid-template-columns:1fr 70px}.component button{grid-column:1/-1}}
 `]
})
export class BundlesComponent{
 private http=inject(HttpClient);private auth=inject(AuthService);
 private url=(['localhost','127.0.0.1'].includes(window.location.hostname)?'http://localhost:3000':'/api')+'/commerce-bundles';
 readonly admin=computed(()=>this.auth.currentUser()?.role==='admin');
 readonly rows=signal<Bundle[]>([]);readonly related=signal<Related[]>([]);readonly options=signal<Options>({listings:[],products:[]});
 readonly loading=signal(false);readonly error=signal('');readonly saving=signal(false);readonly editing=signal(false);
 form=fresh();relation=relatedFresh();
 constructor(){this.load();}
 load(){this.loading.set(true);forkJoin({rows:this.http.get<Bundle[]>(this.url),related:this.http.get<Related[]>(this.url+'/related'),options:this.http.get<Options>(this.url+'/options')}).subscribe({next:r=>{this.rows.set(r.rows);this.related.set(r.related);this.options.set(r.options);this.loading.set(false);},error:()=>{this.error.set('Could not load bundle settings.');this.loading.set(false);}});}
 newBundle(){this.form=fresh();this.editing.set(true);this.error.set('');}
 edit(b:Bundle){this.form={...b,value:b.value/100,components:b.components.map(c=>({...c}))};this.editing.set(true);}
 skuKey(c:{listingId:number;productId:number}){return c.productId?c.listingId+':'+c.productId:'';}
 choose(c:Item,key:string){const [l,p]=key.split(':').map(Number);c.listingId=l||0;c.productId=p||0;}
 slug(id:number){return this.options().listings.find(l=>l.id===id)?.slug??String(id);}
 minor(v:string|undefined){return Number(v??0)/100;}
 save(){if(!this.admin()||this.saving())return;const f=this.form;const body={...f,value:Math.round(f.value*100)};this.submit(f.id?this.http.put(this.url+'/'+f.id,body):this.http.post(this.url,body),()=>this.editing.set(false));}
 resetRelated(){this.relation=relatedFresh();}
 saveRelated(){if(!this.admin()||this.saving())return;this.submit(this.http.post(this.url+'/related',this.relation),()=>this.resetRelated());}
 private submit(request:ReturnType<HttpClient['post']>,done:()=>void){this.saving.set(true);this.error.set('');request.subscribe({next:()=>{this.saving.set(false);done();this.load();},error:e=>{this.saving.set(false);this.error.set(typeof e.error?.message==='string'?e.error.message:'Could not save settings.');}});}
}
