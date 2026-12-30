import {Component,computed,inject,signal} from '@angular/core';
import {CommonModule} from '@angular/common';
import {FormsModule} from '@angular/forms';
import {RouterLink,ActivatedRoute} from '@angular/router';
import {firstValueFrom,timeout} from 'rxjs';
import {ApiService} from '../../core/services/api.service';
import {AuthService} from '../../core/services/auth.service';
import {CommerceCustomer,CustomerOrderSummary} from '../../core/models/commerce-customer.model';
@Component({selector:'app-commerce-customers',imports:[CommonModule,FormsModule,RouterLink],template:`
<div class="p-4 md:p-6 text-zinc-100 space-y-5">
 <header><a routerLink="/ecommerce" class="text-sm text-zinc-400">E-commerce</a><h1 class="text-2xl font-bold mt-1">Customers</h1><p class="text-zinc-400 text-sm">Verified storefront accounts and linked online orders.</p></header>
 <form (ngSubmit)="load()" class="flex flex-wrap gap-2"><input [(ngModel)]="search" name="search" placeholder="Search name, email or phone" aria-label="Search customers" maxlength="100" class="rounded-lg border border-zinc-600 bg-zinc-900 p-2 min-w-0 flex-1"><button class="btn" [disabled]="busy()">Search</button></form>
 @if(error()){<p role="alert" class="p-3 bg-red-950 rounded-lg text-red-200">{{error()}}</p>}
 @if(busy()){<p role="status" class="text-zinc-400">Loading…</p>}
 <div class="grid gap-3 md:grid-cols-2 xl:grid-cols-3">@for(c of customers();track c.id){<article class="rounded-xl border border-zinc-700 bg-zinc-900 p-4 space-y-3"><div class="flex justify-between gap-2"><h2 class="font-semibold break-words min-w-0">{{c.name}}</h2><span class="text-xs" [class]="c.active?'text-emerald-300':'text-red-300'">{{c.active?'Active':'Disabled'}}</span></div><p class="break-all text-sm">{{c.email}}</p><p class="text-xs text-zinc-400">{{c.phone||'No phone'}} · Verified {{c.verifiedAt|date:'mediumDate'}}</p><p class="text-sm">{{c.orderCount}} linked order(s)</p><div class="flex flex-wrap gap-2"><button class="btn" (click)="orders(c)" [disabled]="busy()">Order history</button>@if(admin()){<button class="btn" (click)="toggle(c)" [disabled]="busy()">{{c.active?'Disable account':'Reactivate'}}</button>}</div></article>}@empty{@if(!busy()){<p>No matching customers.</p>}}</div>
 @if(next()!==null){<button class="btn" (click)="load(next()!)" [disabled]="busy()">Load more</button>}
 @if(selected();as c){<section class="rounded-xl bg-zinc-900 border border-zinc-700 p-4 space-y-3"><div class="flex justify-between gap-2"><h2 class="font-semibold">Orders · {{c.name}}</h2><button class="btn" (click)="selected.set(null)">Close</button></div>@for(o of history();track o.id){<div class="flex flex-wrap justify-between gap-2 border-b border-zinc-700 py-3"><div><strong>{{o.orderNumber}}</strong><p class="text-xs text-zinc-400">{{o.createdAt|date:'mediumDate'}} · {{o.status}} · {{o.paymentStatus}}</p></div><strong>{{o.totalMinor/100|currency:'EGP':'code'}}</strong></div>}@empty{<p class="text-zinc-400">No linked orders.</p>}@if(orderNext()!==null){<button class="btn" (click)="orders(c,orderNext()!)" [disabled]="busy()">Load more orders</button>}</section>}
 </div>`,styles:[`.btn{border:1px solid #52525b;border-radius:8px;padding:.55rem .85rem;font-size:.875rem;cursor:pointer}.btn:disabled{opacity:.5;cursor:not-allowed}`]})
export class CustomersComponent{
 private api=inject(ApiService);private auth=inject(AuthService);readonly admin=computed(()=>this.auth.currentUser()?.role==='admin');
 readonly customers=signal<CommerceCustomer[]>([]);readonly next=signal<number|null>(null);readonly selected=signal<CommerceCustomer|null>(null);readonly history=signal<CustomerOrderSummary[]>([]);readonly orderNext=signal<number|null>(null);readonly busy=signal(false);readonly error=signal('');search=inject(ActivatedRoute).snapshot.queryParamMap.get('search')??'';private applied='';
 constructor(){void this.load();}
 private async run(fn:()=>Promise<void>){if(this.busy())return;this.busy.set(true);this.error.set('');try{await fn();}catch{this.error.set('Could not complete the request. Refresh and retry.');}finally{this.busy.set(false);}}
 private async fetch(offset:number){if(!offset)this.applied=this.search.trim();const r=await firstValueFrom(this.api.getCommerceCustomers(this.applied,offset).pipe(timeout(15000)));this.customers.set(offset?[...this.customers(),...r.items]:r.items);this.next.set(r.nextOffset);}
 load(offset=0){return this.run(()=>this.fetch(offset));}
 orders(c:CommerceCustomer,offset=0){return this.run(async()=>{const r=await firstValueFrom(this.api.getCommerceCustomerOrders(c.id,offset).pipe(timeout(15000)));this.selected.set(c);this.history.set(offset?[...this.history(),...r.items]:r.items);this.orderNext.set(r.nextOffset);});}
 toggle(c:CommerceCustomer){if(!this.admin()||!confirm(c.active?'Disable this account and revoke its sessions?':'Reactivate this account?'))return;return this.run(async()=>{await firstValueFrom(this.api.setCommerceCustomerStatus(c.id,!c.active,c.revision).pipe(timeout(15000)));await this.fetch(0);this.selected.set(null);});}
}
