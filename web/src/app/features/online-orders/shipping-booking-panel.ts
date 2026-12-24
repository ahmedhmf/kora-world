import {Component,DestroyRef,computed,effect,inject,input,output,signal} from '@angular/core';
import {FormsModule} from '@angular/forms';
import {CurrencyPipe} from '@angular/common';
import {RouterLink} from '@angular/router';
import {forkJoin,timeout} from 'rxjs';
import {takeUntilDestroyed} from '@angular/core/rxjs-interop';
import {ApiService} from '../../core/services/api.service';
import {AuthService} from '../../core/services/auth.service';
import {OnlineOrder,ShippingBooking,ShippingProvider} from '../../core/models/online-order.model';
import {printPackingLabel} from './shipping-packing-label';

type Update='pickup'|'eta'|'cancel'|'cost';
@Component({selector:'app-shipping-booking-panel',imports:[FormsModule,CurrencyPipe,RouterLink],template:`
<section class="rounded-xl border border-zinc-700 bg-zinc-900/60 p-4 space-y-3 text-sm">
 <div class="flex flex-wrap justify-between gap-2 items-center"><h3 class="font-semibold">Courier booking</h3><a routerLink="/ecommerce/shipping-providers" class="text-zinc-400 underline">Providers</a></div>
 @if(error()){<p role="alert" class="text-red-300">{{error()}}</p>}
 @if(loading()){<p role="status" class="text-zinc-400">Loading shipping details…</p>}
 @else if(current();as b){
  <div class="flex flex-wrap justify-between gap-2"><div><p class="text-base font-semibold">{{b.providerName}}</p><p class="break-all text-zinc-400">{{b.trackingNumber}}</p></div><span class="text-emerald-300">{{b.status==='handed_off'?'Handed off':'Booking recorded'}}</span></div>
  <div class="grid grid-cols-2 gap-3 text-xs"><div><p class="text-zinc-400">Pickup</p><p>{{b.pickupStatus.replaceAll('_',' ')}} {{b.pickupDate||''}}</p></div><div><p class="text-zinc-400">Estimated delivery</p><p>{{b.estimatedDelivery||'Not set'}}</p></div><div><p class="text-zinc-400">Customer shipping charge</p><p>{{order().shippingMinor/100|currency:'EGP':'code'}}</p></div><div><p class="text-zinc-400">Verified shipping cost</p><p>{{b.actualCostMinor===null?'Not recorded':((b.actualCostMinor/100)|currency:'EGP':'code')}}</p></div></div>
  @if(b.bookingReference){<p class="break-all text-zinc-400">Booking ref: {{b.bookingReference}}</p>}
  @if(b.pickupReference){<p class="break-all text-zinc-400">Pickup ref: {{b.pickupReference}}</p>}
  @if(b.costReference){<p class="break-all text-zinc-400">Cost ref: {{b.costReference}}</p>}
  <div class="flex flex-wrap gap-2">
   @if(['packed','dispatched','out_for_delivery'].includes(order().shipmentStatus||'')){<button class="btn" type="button" [disabled]="locked()" (click)="print(b)">Print packing label</button>}
   @if(b.status==='booked'){<button class="btn" type="button" [disabled]="locked()" (click)="start('pickup')">Record pickup</button><button class="btn danger" type="button" [disabled]="locked()" (click)="start('cancel')">Cancel booking</button>}
   @if(['packed','dispatched','out_for_delivery'].includes(order().shipmentStatus||'')){<button class="btn" type="button" [disabled]="locked()" (click)="start('eta')">Update estimate</button>}
   @if(admin()&&b.status==='handed_off'&&b.actualCostMinor===null){<button class="btn" type="button" [disabled]="locked()" (click)="start('cost')">Record shipping cost</button>}
  </div>
  @if(action();as a){
   <form (ngSubmit)="update(b,a)" class="space-y-3 border-t border-zinc-700 pt-3">
    @if(a==='pickup'){<label>Pickup status<select name="pickup" [(ngModel)]="pickupStatus"><option value="requested">Requested with courier</option><option value="scheduled">Confirmed schedule</option></select></label>}
    @if(a==='eta'||a==='pickup'&&pickupStatus==='scheduled'){<label>{{a==='eta'?'Estimated delivery (optional)':'Pickup date'}}<input type="date" name="date" [(ngModel)]="date"></label>}
    @if(a!=='eta'){<label>{{a==='cost'?'Invoice / statement reference':a==='cancel'?'Verified cancellation reference':'Pickup reference'}}<input name="reference" [(ngModel)]="reference" maxlength="160" required></label>}
    @if(a==='cost'){<label>Actual shipping cost (EGP)<input type="number" min="0" step="0.01" name="amount" [(ngModel)]="amount" required></label><p class="text-xs text-zinc-400">Record verified cost only. Do not treat this as an additional COD settlement fee or payment.</p>}
    <label class="flex gap-2 items-start"><input type="checkbox" name="verified" [(ngModel)]="verified"><span>{{a==='cancel'?'I confirm the courier booking and pickup have been cancelled externally, or the internal delivery has been cancelled.':'I verified this information with the courier or delivery team.'}}</span></label>
    <div class="flex gap-2"><button class="primary" type="submit" [disabled]="locked()||!verified">Save update</button><button class="btn" type="button" [disabled]="locked()" (click)="action.set(null)">Close</button></div>
   </form>
  }
 } @else if(order().shipmentStatus==='packed'){
  <p class="text-zinc-400">Choose a delivery provider. Booking does not issue stock; dispatch still requires physical handoff.</p>
  <form (ngSubmit)="book()" class="space-y-3"><label>Provider<select name="provider" [(ngModel)]="providerCode"><option value="">Select provider</option>@for(p of available();track p.code){<option [value]="p.code">{{p.name}} · {{p.mode==='internal'?'Internal':'Manual'}}</option>}</select></label>
   @if(chosen()?.mode==='external_manual'){
    <p class="text-xs text-zinc-400">Create the shipment in the courier portal first, then enter its real references here.</p>
    <label>Booking reference<input name="booking" [(ngModel)]="bookingReference" maxlength="160" required></label><label>Tracking number<input name="tracking" [(ngModel)]="tracking" maxlength="120" required></label>
    <label class="flex gap-2"><input type="checkbox" name="verified" [(ngModel)]="verified"> I verified the booking in the courier portal.</label>
   }
   <label>Estimated delivery (optional)<input type="date" name="eta" [(ngModel)]="eta"></label>
   <button class="primary" type="submit" [disabled]="locked()||!chosen()||chosen()?.mode==='external_manual'&&!verified">Record booking</button>
  </form>
 } @else {<p class="text-zinc-400">No active provider booking recorded for this shipment.</p>}
 @if(cancelled().length){<details><summary class="text-zinc-400 cursor-pointer">Previous cancelled bookings ({{cancelled().length}})</summary>@for(b of cancelled();track b.id){<p class="text-xs break-all mt-2">{{b.providerName}} · {{b.trackingNumber}} · {{b.cancelReference}}</p>}</details>}
</section>`,styles:[`label{display:block;color:#d4d4d8}input:not([type=checkbox]),select{display:block;width:100%;margin-top:5px;border:1px solid #52525b;border-radius:6px;padding:.55rem;background:#09090b;color:#fafafa;min-width:0}input[type=checkbox]{accent-color:#dc2626}.btn,.primary{border-radius:6px;padding:.5rem .75rem;font:inherit}.btn{border:1px solid #52525b}.danger{color:#fca5a5}.primary{background:#dc2626;color:white;font-weight:600}button:disabled{opacity:.5;cursor:not-allowed}`]})
export class ShippingBookingPanel{
 readonly order=input.required<OnlineOrder>();readonly disabled=input(false);readonly changed=output<void>();
 private api=inject(ApiService);private auth=inject(AuthService);private destroy=inject(DestroyRef);
 readonly admin=computed(()=>this.auth.currentUser()?.role==='admin');
 readonly providers=signal<ShippingProvider[]>([]);readonly bookings=signal<ShippingBooking[]>([]);
 readonly available=computed(()=>this.providers().filter(p=>p.active));
 readonly current=computed(()=>this.bookings().find(b=>b.status!=='cancelled')??null);
 readonly cancelled=computed(()=>this.bookings().filter(b=>b.status==='cancelled'));
 readonly loading=signal(true);readonly saving=signal(false);readonly locked=computed(()=>this.disabled()||this.loading()||this.saving());readonly error=signal('');readonly action=signal<Update|null>(null);
 providerCode='';bookingReference='';tracking='';eta='';verified=false;pickupStatus='requested';date='';reference='';amount:number|null=null;
 constructor(){effect(onCleanup=>{const id=this.order().id;this.loading.set(true);this.error.set('');const sub=forkJoin({providers:this.api.getShippingProviders(),bookings:this.api.getShippingBookings(id)}).pipe(timeout(15000)).subscribe({next:r=>{this.providers.set(r.providers);this.bookings.set(r.bookings);this.loading.set(false);},error:()=>{this.error.set('Could not load booking details. Reload the order.');this.loading.set(false);}});onCleanup(()=>sub.unsubscribe());});}
 chosen(){return this.available().find(p=>p.code===this.providerCode);}
 start(action:Update){this.action.set(action);this.verified=false;this.reference='';this.date=action==='eta'?this.current()?.estimatedDelivery||'':'';this.pickupStatus='requested';this.amount=null;this.error.set('');}
 private save(request:ReturnType<ApiService['createShippingBooking']>){this.saving.set(true);this.error.set('');request.pipe(timeout(15000),takeUntilDestroyed(this.destroy)).subscribe({next:r=>{this.saving.set(false);this.bookings.set(r);this.action.set(null);this.changed.emit();},error:e=>{this.saving.set(false);this.error.set(typeof e.error?.message==='string'?e.error.message:'Could not confirm the change. Reload the order before retrying.');}});}
 book(){const p=this.chosen();if(!p||this.locked())return;this.save(this.api.createShippingBooking(this.order().id,{providerCode:p.code,estimatedDelivery:this.eta||null,...(p.mode==='external_manual'?{bookingReference:this.bookingReference.trim(),trackingNumber:this.tracking.trim(),verified:this.verified}:{})}));}
 update(b:ShippingBooking,a:Update){if(this.locked()||!this.verified)return;const amountMinor=this.amount===null?null:Math.round(this.amount*100);if(a==='cost'&&(amountMinor===null||amountMinor<0||!Number.isSafeInteger(amountMinor)||Math.abs(this.amount!*100-amountMinor)>0.00001)){this.error.set('Enter valid cost with up to two decimals.');return;}this.save(this.api.updateShippingBooking(this.order().id,b.id,{action:a,revision:b.revision,verified:true,...(a==='pickup'?{pickupStatus:this.pickupStatus,date:this.pickupStatus==='scheduled'?this.date:null,reference:this.reference}:a==='eta'?{date:this.date||null}:a==='cost'?{amountMinor,reference:this.reference}:{reference:this.reference})}));}
 print(b:ShippingBooking){if(!printPackingLabel(this.order(),b))this.error.set('Allow pop-ups to print the label.');}
}
