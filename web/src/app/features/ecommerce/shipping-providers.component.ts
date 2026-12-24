import {Component,computed,inject,signal} from '@angular/core';
import {FormsModule} from '@angular/forms';
import {RouterLink} from '@angular/router';
import {ApiService} from '../../core/services/api.service';
import {AuthService} from '../../core/services/auth.service';
import {ShippingProvider} from '../../core/models/online-order.model';
import {timeout} from 'rxjs';
const empty=():ShippingProvider=>({code:'',name:'',mode:'external_manual',active:false,revision:0});
@Component({selector:'app-shipping-providers',imports:[FormsModule,RouterLink],template:`
<div class="p-4 md:p-6 space-y-5 text-zinc-100">
 <div class="flex flex-wrap justify-between items-end gap-3"><div><a routerLink="/ecommerce/shipping" class="text-sm text-zinc-400 hover:text-white">Shipping & fulfillment</a><h1 class="text-2xl font-bold mt-1">Shipping providers</h1><p class="text-zinc-400 mt-1 text-sm">Manage delivery methods and courier profiles.</p></div><div class="flex gap-2"><button (click)="load()" [disabled]="busy()" class="btn">Refresh</button>@if(admin()){<button (click)="edit()" [disabled]="busy()" class="primary">Add provider</button>}</div></div>
 <div class="rounded-xl border border-zinc-700 bg-zinc-900 p-4 text-sm text-zinc-300">KORA Delivery creates an internal tracking number. External manual providers record bookings made in the courier portal. No courier API calls, live pickup requests or payments are made here.</div>
 @if(error()){<p role="alert" class="rounded-lg bg-red-950 p-3 text-red-200">{{error()}}</p>}
 @if(busy()){<p role="status" class="text-zinc-400">Working…</p>}
 <div class="grid md:grid-cols-2 xl:grid-cols-3 gap-3">@for(p of providers();track p.code){
  <article class="rounded-xl bg-zinc-900 border border-zinc-700 p-4 space-y-3"><div class="flex gap-3 justify-between items-start"><div class="min-w-0"><h2 class="font-semibold text-lg break-words">{{p.name}}</h2><p class="text-zinc-400 text-xs break-all">{{p.code}}</p></div><span class="rounded-full px-2 py-1 text-xs" [class]="p.active?'bg-emerald-950 text-emerald-300':'bg-zinc-800 text-zinc-400'">{{p.active?'Active':'Inactive'}}</span></div><p class="text-sm">{{p.mode==='internal'?'Internal delivery':'External · manual booking'}}</p>@if(admin()){<button (click)="edit(p)" [disabled]="busy()" class="btn">Edit settings</button>}</article>
 } @empty { @if(!busy()){<p class="text-zinc-400">No providers configured.</p>} }</div>
 @if(editing()){
 <form (ngSubmit)="save()" class="rounded-xl border border-zinc-700 bg-zinc-900 p-4 md:p-5 max-w-xl space-y-4">
 <h2 class="text-lg font-semibold">{{form.revision?'Edit provider':'New provider'}}</h2>
 <label>Provider code<input name="code" [(ngModel)]="form.code" [readonly]="!!form.revision" pattern="[a-z0-9]+(-[a-z0-9]+)*" maxlength="40" placeholder="e.g. bosta" required></label>
 <label>Display name<input name="name" [(ngModel)]="form.name" maxlength="100" required placeholder="Courier name"></label>
 <label>Delivery method<select name="mode" [(ngModel)]="form.mode" [disabled]="!!form.revision"><option value="internal">Internal delivery</option><option value="external_manual">External manual booking</option></select></label>
 <label class="flex items-center gap-2"><input type="checkbox" name="active" [(ngModel)]="form.active"> Available for new bookings</label>
 <div class="flex flex-wrap gap-2"><button type="submit" class="primary" [disabled]="busy()">Save provider</button><button type="button" class="btn" [disabled]="busy()" (click)="editing.set(false)">Cancel</button></div>
 </form>
 }
</div>`,styles:[`label{display:block;color:#d4d4d8;font-size:.875rem}input:not([type=checkbox]),select{display:block;width:100%;margin-top:.35rem;color:#fafafa;background:#09090b;border:1px solid #52525b;border-radius:8px;padding:.65rem;min-width:0}input[type=checkbox]{accent-color:#dc2626}.btn,.primary{border-radius:8px;padding:.65rem 1rem;font-size:.875rem;font-weight:600}.btn{border:1px solid #52525b}.primary{background:#dc2626;color:white}button:disabled{opacity:.5;cursor:not-allowed}`]})
export class ShippingProvidersComponent{
 private api=inject(ApiService);private auth=inject(AuthService);
 readonly admin=computed(()=>this.auth.currentUser()?.role==='admin');
 readonly providers=signal<ShippingProvider[]>([]);readonly error=signal('');readonly busy=signal(false);readonly editing=signal(false);
 form=empty();
 constructor(){this.load();}
 load(){if(this.busy())return;this.busy.set(true);this.error.set('');this.api.getShippingProviders().pipe(timeout(15000)).subscribe({next:p=>{this.providers.set(p);this.busy.set(false);},error:()=>{this.error.set('Could not load providers.');this.busy.set(false);}});}
 edit(p?:ShippingProvider){this.error.set('');this.form=p?{...p}:empty();this.editing.set(true);}
 save(){if(!this.admin()||this.busy())return;this.busy.set(true);this.error.set('');this.api.saveShippingProvider(this.form).pipe(timeout(15000)).subscribe({next:p=>{this.providers.set(p);this.busy.set(false);this.editing.set(false);},error:e=>{this.error.set(typeof e.error?.message==='string'?e.error.message:'Could not save. Refresh and retry.');this.busy.set(false);}});}
}
