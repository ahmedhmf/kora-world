import {Component,inject,signal,computed} from '@angular/core';
import {HttpClient} from '@angular/common/http';
import {CurrencyPipe} from '@angular/common';
import {RouterLink} from '@angular/router';
import {timeout} from 'rxjs';
type Metrics={enabled:boolean;consented:number;queued:number;accepted:number;failed:number;review:number;stopped:number;linkOrders:number;deliveredPaidMinor:string};
@Component({selector:'app-cart-recovery',imports:[CurrencyPipe,RouterLink],template:`
<div class="space-y-6 p-4 md:p-6">
 <div class="flex flex-wrap items-center justify-between gap-4"><div><a routerLink="/online-orders" class="text-sm text-zinc-400">E-commerce</a><h1 class="text-2xl font-bold text-white mt-1">Cart recovery</h1><p class="text-zinc-400 mt-1">Opt-in reminders · rolling 90 days</p></div><button class="px-4 py-2 rounded-lg border border-zinc-600 text-white" [disabled]="loading()" (click)="load()">Refresh</button></div>
 @if(error()){<p role="alert" class="bg-red-950 p-4 rounded-lg text-red-200">{{error()}}</p>}
 @if(loading()){<p role="status" class="text-zinc-400">Loading recovery metrics…</p>}
 @if(metrics();as m){
  <div class="rounded-xl border border-zinc-700 bg-zinc-900 p-4 text-zinc-200"><strong>{{m.enabled?'Reminder requests enabled':'Reminder requests disabled'}}</strong><p class="mt-1 text-sm text-zinc-400">Only explicitly requested reminders are sent, approximately two hours after saving. One per email per seven days. Stock and prices are not reserved.</p></div>
  <div class="grid grid-cols-2 lg:grid-cols-4 gap-3">
   @for(card of cards();track card.label){<div class="rounded-xl border border-zinc-700 bg-zinc-900 p-4 min-w-0"><p class="text-sm text-zinc-400">{{card.label}}</p><p class="mt-2 text-2xl font-bold text-white">{{card.value}}</p></div>}
   <div class="rounded-xl border border-zinc-700 bg-zinc-900 p-4 min-w-0"><p class="text-sm text-zinc-400">Paid & delivered link revenue</p><p class="mt-2 text-xl font-bold text-white break-words">{{(+m.deliveredPaidMinor/100)|currency:'EGP'}}</p></div>
  </div>
  <p class="text-sm text-zinc-400">Provider accepted does not guarantee delivery. Uncertain sends are not automatically retried; review Brevo logs. Link orders are attributed by the recovery credential, not an estimate of incremental sales.</p>
 }
</div>`})
export class CartRecoveryComponent{
 private http=inject(HttpClient);
 private url=(['localhost','127.0.0.1'].includes(window.location.hostname)?'http://localhost:3000':'/api')+'/commerce-cart-recovery';
 readonly metrics=signal<Metrics|null>(null);readonly loading=signal(false);readonly error=signal('');
 readonly cards=computed(()=>{const m=this.metrics();return m?[{label:'Saved carts',value:m.consented},{label:'Queued',value:m.queued},{label:'Provider accepted',value:m.accepted},{label:'Orders via recovery link',value:m.linkOrders},{label:'Opted out',value:m.stopped},{label:'Failed',value:m.failed},{label:'Delivery uncertain',value:m.review}]:[];});
 constructor(){this.load();}
 load(){this.loading.set(true);this.error.set('');this.http.get<Metrics>(this.url).pipe(timeout(15000)).subscribe({next:m=>{this.metrics.set(m);this.loading.set(false);},error:()=>{this.error.set('Could not load cart recovery metrics.');this.loading.set(false);}});}
}
