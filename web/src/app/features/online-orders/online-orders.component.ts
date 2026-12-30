import {ShippingBookingPanel} from './shipping-booking-panel';
import { Component, DestroyRef, OnInit, inject, signal, computed } from '@angular/core';
import { ActivatedRoute, RouterLink } from '@angular/router';
import { CurrencyPipe, DatePipe } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { forkJoin, Subscription } from 'rxjs';
import { ApiService } from '../../core/services/api.service';
import { AuthService } from '../../core/services/auth.service';
import { Product } from '../../core/models/product.model';
import { OnlineOrder, OnlineOrderInput, OrderAction, OrderSummary, ShippingCountry, ShippingRate } from '../../core/models/online-order.model';

type DraftLine=OnlineOrderInput['items'][number]&{label:string};
const emptyCustomer=()=>({customerName:'',customerPhone:'',customerEmail:'',shippingAddress:'',shippingCity:'',shippingGovernorate:''});
const money=(value:number|null):number|null=>{
  if(value===null||!Number.isFinite(value)||value<0)return null;
  const rounded=Math.round(value*100);
  return Math.abs(value*100-rounded)<0.00001&&rounded<=2147483647?rounded:null;
};
const message=(err:{error?:{message?:unknown}})=>typeof err?.error?.message==='string'?err.error.message:'Request failed. Refresh and retry.';
@Component({
  selector:'app-online-orders',standalone:true,imports:[FormsModule,CurrencyPipe,DatePipe,RouterLink,ShippingBookingPanel],
  templateUrl:'./online-orders.component.html',
})
export class OnlineOrdersComponent implements OnInit {
  private api=inject(ApiService);
  private route=inject(ActivatedRoute,{optional:true});
  readonly queue = this.route?.snapshot?.data?.['queue'] as 'shipping'|'payments'|undefined;
  readonly title = this.queue==='shipping'?'Shipping & Fulfillment':this.queue==='payments'?'Payments':'Online Orders';
  private auth=inject(AuthService);
  private destroy=inject(DestroyRef);
  private listRequest?:Subscription;
  private detailRequest?:Subscription;
  private quoteRequest?:Subscription;
  readonly isAdmin=computed(()=>this.auth.currentUser()?.role==='admin');
  readonly statuses=[{value:'',label:'All orders'},{value:'awaiting_payment',label:'Awaiting payment'},{value:'confirmed',label:'Confirmed'},{value:'fulfilled',label:'Fulfilled'},{value:'expired',label:'Expired'},{value:'cancelled',label:'Cancelled'}];
  readonly orders=signal<OrderSummary[]>([]);
  readonly selected=signal<OnlineOrder|null>(null);
  readonly products=signal<Product[]>([]);
  readonly lines=signal<DraftLine[]>([]);
  readonly loading=signal(false);
  readonly detailLoading=signal(false);
  readonly busy=signal(false);
  readonly error=signal('');
  readonly detailError=signal('');
  readonly formError=signal('');
  readonly quoteLoading=signal(false);
  readonly quote=signal<number|null>(null);
  readonly creating=signal(false);
  readonly nextBefore=signal<number|null>(null);
  readonly subtotal=computed(()=>this.lines().reduce((sum,l)=>sum+l.quantity*l.expectedUnitPriceMinor,0));
  readonly action=signal<OrderAction|null>(null);
  readonly checkoutUrl=signal<string|null>(null);
  requestTestCheckout(){
    const o=this.selected();
    if(!o||this.busy()||!this.isAdmin()||!o.testCheckoutAvailable||o.paymentAttempt)return;
    this.busy.set(true);this.detailError.set('');this.checkoutUrl.set(null);
    this.api.startTestCheckout(o.id).pipe(takeUntilDestroyed(this.destroy)).subscribe({
      next:r=>{this.busy.set(false);this.select(o.id);this.checkoutUrl.set(r.checkoutUrl);},
      error:e=>{this.busy.set(false);this.select(o.id);this.detailError.set(message(e));}
    });
  }
  readonly rates=signal<ShippingRate[]>([]);
  readonly shippingCountries=signal<ShippingCountry[]>([]);
  readonly configuredRegions=computed(()=>new Set(this.rates().map(r=>r.regionName??r.governorate)));
  rateCountry:'EG'='EG';
  get rateRegions(){return this.shippingCountries().find(c=>c.code===this.rateCountry)?.regions??[];}
  readonly showRates=signal(false);
  readonly rateBusy=signal(false);
  readonly rateError=signal('');
  rateForm={governorate:'',rate:0 as number|null,free:null as number|null,active:true,revision:0};
  shippingMode:'manual'|'zone'='manual';
  paymentMethod:'prepaid'|'cod'='prepaid';
  zoneKey='';
  zoneBusy=signal(false);
  courier='';
  trackingNumber='';
  restockChoice='' as ''|'yes'|'no';
  filter='';
  toggleRates(){
    this.showRates.update(v=>!v);
    if(this.showRates())this.refreshRates();
  }
  refreshRates(){this.rateBusy.set(true);this.rateError.set('');forkJoin({rates:this.api.getShippingRates(),countries:this.api.getShippingRegions()}).pipe(takeUntilDestroyed(this.destroy)).subscribe({
    next:r=>{this.rates.set(r.rates);this.shippingCountries.set(r.countries);this.rateBusy.set(false);},error:e=>{this.rateError.set(message(e));this.rateBusy.set(false);}
  });}
  editRate(r:ShippingRate){this.rateForm={governorate:r.governorate,rate:r.rateMinor/100,free:r.freeFromMinor===null?null:r.freeFromMinor/100,active:r.active,revision:r.revision};}
  clearRate(){this.rateForm={governorate:'',rate:0,free:null,active:true,revision:0};}
  saveRate(){
    if(this.rateForm.revision===0&&(!this.rateRegions.some(r=>r.value===this.rateForm.governorate)||this.configuredRegions().has(this.rateForm.governorate))){this.rateError.set('Select an unconfigured governorate, or edit the existing rate.');return;}
    const rate=money(this.rateForm.rate),free=this.rateForm.free===null?null:money(this.rateForm.free);
    if(!this.rateForm.governorate.trim()||rate===null||(this.rateForm.free!==null&&(free===null||free===0))){this.rateError.set('Enter valid rate and optional positive free-shipping threshold.');return;}
    this.rateBusy.set(true);this.rateError.set('');
    this.api.saveShippingRate({country:this.rateCountry,governorate:this.rateForm.governorate,rateMinor:rate,freeFromMinor:free,active:this.rateForm.active,revision:this.rateForm.revision}).pipe(takeUntilDestroyed(this.destroy)).subscribe({
      next:r=>{this.rates.set(r);this.clearRate();this.rateBusy.set(false);},error:e=>{this.rateError.set(message(e));this.rateBusy.set(false);}
    });
  }
  currentZoneKey(){return this.customer.shippingGovernorate.trim().toLowerCase()+'|'+this.subtotal();}
  quoteShipping(){
    if(!this.customer.shippingGovernorate.trim()||!this.subtotal()){this.formError.set('Choose a governorate and add products first.');return;}
    const key=this.currentZoneKey();this.zoneKey='';this.zoneBusy.set(true);this.formError.set('');
    this.api.getShippingQuote(this.customer.shippingGovernorate,this.subtotal()).pipe(takeUntilDestroyed(this.destroy)).subscribe({
      next:r=>{this.zoneBusy.set(false);if(this.currentZoneKey()===key&&this.shippingMode==='zone'){this.shippingAmount=r.shippingMinor/100;this.zoneKey=key;}},
      error:e=>{this.zoneBusy.set(false);this.formError.set(message(e));}
    });
  }
  actionLabel(a:OrderAction){return ({'cod-settlement':'Record courier settlement',confirm:'Record verified payment','refund-cancel':'Record completed refund & cancel',fulfill:'Confirm legacy physical fulfillment',cancel:'Cancel unpaid order',pack:'Confirm packing',dispatch:'Dispatch and issue stock','out-for-delivery':'Confirm out for delivery',deliver:'Confirm delivery',fail:'Record failed delivery',return:'Receive full returned shipment','refund-return':'Record completed return refund'})[a];}
  actionAcknowledgement(a:OrderAction){return ({'cod-settlement':'I verified the courier statement and actual net amount received.',confirm:'I verified full payment externally.','refund-cancel':'I verified the full refund externally.',fulfill:'I confirm physical stock is being issued.',cancel:'I confirm this order is unpaid and should be cancelled.',pack:'I verified all items are packed.',dispatch:'I confirm all items are being handed to the courier; stock will be issued.','out-for-delivery':'I verified the courier reports this shipment is out for delivery.',deliver:'I verified delivery to the customer.',fail:'I verified the failed delivery; stock has not yet returned.',return:'I physically received the full shipment and inspected the items.','refund-return':'I verified the full refund externally.'})[a];}

  customer=emptyCustomer();
  shippingAmount:number|null=0;
  productId:number|null=null;
  quantity:number|null=1;
  requestKey='';
  actionReference='';
  actionAmount:number|null=null;
  settlementFee:number|null=null;
  settlementNet:number|null=null;
  actionReason='';
  acknowledged=false;
  ngOnInit(){
    this.load();
    const linkedOrder=Number(this.route?.snapshot?.queryParamMap.get('orderId'));if(Number.isSafeInteger(linkedOrder)&&linkedOrder>0)this.select(linkedOrder);
    if(this.queue==='shipping' && this.route?.snapshot?.queryParamMap.get('rates')==='true' && this.isAdmin())this.toggleRates();
  }
  statusLabel(value:string){return this.statuses.find(s=>s.value===value)?.label??value;}
  paymentLabel(value:string){return value==='pending'?'Not paid':value==='paid'?'Paid':'Refund recorded';}
  load(more=false){
    const before=more?this.nextBefore():null;
    if(more&&!before)return;
    this.listRequest?.unsubscribe();
    this.loading.set(true);this.error.set('');
    if(!more){this.orders.set([]);this.nextBefore.set(null);}
    this.listRequest=this.api.getOnlineOrders(this.filter,before??undefined,this.queue).pipe(takeUntilDestroyed(this.destroy)).subscribe({
      next:r=>{this.orders.set(more?[...this.orders(),...r.orders]:r.orders);this.nextBefore.set(r.nextBefore);this.loading.set(false);},
      error:e=>{this.error.set(message(e));this.loading.set(false);}
    });
  }
  select(id:number){
    if(this.busy())return;
    this.detailRequest?.unsubscribe();this.checkoutUrl.set(null);this.selected.set(null);this.action.set(null);this.detailError.set('');this.detailLoading.set(true);
    this.detailRequest=this.api.getOnlineOrder(id).pipe(takeUntilDestroyed(this.destroy)).subscribe({
      next:r=>{this.selected.set(r);this.detailLoading.set(false);},error:e=>{this.detailError.set(message(e));this.detailLoading.set(false);}
    });
  }
  start(){
    if(this.busy())return;
    this.creating.set(true);this.formError.set('');this.customer=emptyCustomer();this.shippingAmount=0;this.shippingMode='manual';this.paymentMethod='prepaid';this.zoneKey='';this.lines.set([]);
    this.requestKey=crypto.randomUUID();this.productId=null;this.quantity=1;this.quote.set(null);
    this.api.getProducts().pipe(takeUntilDestroyed(this.destroy)).subscribe({next:p=>this.products.set(p.filter(x=>x.isActive)),error:e=>this.formError.set(message(e))});
  }
  closeForm(){
    if(this.busy())return;
    this.quoteRequest?.unsubscribe();this.quoteLoading.set(false);this.creating.set(false);
  }
  quoteProduct(id:number|null){
    this.productId=id;this.quoteRequest?.unsubscribe();this.quote.set(null);this.formError.set('');this.quoteLoading.set(false);
    if(!id)return;
    this.quoteLoading.set(true);
    this.quoteRequest=this.api.getRetailPrices(id).pipe(takeUntilDestroyed(this.destroy)).subscribe({
      next:prices=>{const p=prices.find(x=>x.code==='EG-RETAIL-EGP'&&x.priceReady&&x.taxTreatment==='inclusive');this.quote.set(p?.amountMinor??null);
        this.quoteLoading.set(false);if(!p?.amountMinor)this.formError.set('This SKU has no ready Egypt retail price.');},
      error:e=>{this.formError.set(message(e));this.quoteLoading.set(false);}
    });
  }
  addLine(){
    const id=this.productId,qty=this.quantity,price=this.quote(),product=this.products().find(p=>p.id===id);
    if(!id||!product||!price||qty===null||!Number.isInteger(qty)||qty<1||qty>100000||this.lines().length>=50){this.formError.set('Choose a priced product and a positive whole quantity.');return;}
    if(this.lines().some(l=>l.productId===id)){this.formError.set('This SKU is already in the order. Remove it to change the quantity.');return;}
    this.lines.update(l=>[...l,{productId:id,quantity:qty,expectedUnitPriceMinor:price,label:product.name+' · '+product.articleNumber+(product.size?' · '+product.size:'')}]);
    this.productId=null;this.quantity=1;this.quote.set(null);this.formError.set('');
  }
  removeLine(id:number){this.lines.update(l=>l.filter(x=>x.productId!==id));}
  shippingMinor(){return money(this.shippingAmount);}
  create(){
    if(this.busy())return;
    if(this.shippingMode==='zone'&&this.zoneKey!==this.currentZoneKey()){this.formError.set('Refresh the shipping quote for the current destination and items.');return;}
    const shipping=this.shippingMinor();
    if(shipping===null||!this.lines().length||this.subtotal()+shipping>2147483647){this.formError.set('Add valid products and a shipping amount with at most two decimal places.');return;}
    this.detailRequest?.unsubscribe();this.detailLoading.set(false);
    this.busy.set(true);this.formError.set('');
    const dto:OnlineOrderInput={...this.customer,requestKey:this.requestKey,shippingMinor:shipping,shippingMode:this.shippingMode,paymentMethod:this.paymentMethod,
      items:this.lines().map(({label,...line})=>line)};
    this.api.createOnlineOrder(dto).pipe(takeUntilDestroyed(this.destroy)).subscribe({
      next:o=>{this.busy.set(false);this.closeForm();this.checkoutUrl.set(null);this.selected.set(o);this.action.set(null);this.detailError.set('');this.load();},
      error:e=>{this.busy.set(false);this.formError.set(message(e));}
    });
  }
  begin(action:OrderAction){this.action.set(action);this.actionReference='';this.actionAmount=null;this.settlementFee=null;this.settlementNet=null;this.actionReason='';this.courier=action==='dispatch'?(this.selected()?.shippingBooking?.providerName??''):'';this.trackingNumber=action==='dispatch'?(this.selected()?.shippingBooking?.trackingNumber??''):'';this.restockChoice='';this.acknowledged=false;this.detailError.set('');}
  submitAction(){
    const o=this.selected(),action=this.action();
    if(!o||!action||!this.acknowledged||this.busy())return;
    const body:Record<string,unknown>={};
    if(action==='cod-settlement'){
      const gross=money(this.actionAmount),fee=money(this.settlementFee),net=money(this.settlementNet);
      if(gross!==o.totalMinor||fee===null||net===null||gross-fee!==net||!this.actionReference.trim()){this.detailError.set('Enter verified settlement reference, exact gross amount, fee and net received.');return;}
      body['reference']=this.actionReference;body['grossMinor']=gross;body['feeMinor']=fee;body['netMinor']=net;
    }
    if(action==='confirm'||action==='refund-cancel'||action==='refund-return'){
      const amount=money(this.actionAmount);
      if(amount!==o.totalMinor||!this.actionReference.trim()){this.detailError.set('Enter verified external reference and the exact order total.');return;}
      body['reference']=this.actionReference;body['amountMinor']=amount;
    }
    if(action==='cancel'||action==='refund-cancel'||action==='fail'||action==='return'){
      if(!this.actionReason.trim()){this.detailError.set('Enter a cancellation reason.');return;}body['reason']=this.actionReason;
    }
    if(action==='dispatch'){if(!this.courier.trim()||!this.trackingNumber.trim()){this.detailError.set('Enter courier and tracking number.');return;}body['courier']=this.courier;body['trackingNumber']=this.trackingNumber;}
    if(action==='return'){if(!this.restockChoice){this.detailError.set('Select a stock inspection outcome.');return;}body['restock']=this.restockChoice==='yes';}
    this.busy.set(true);this.detailError.set('');
    this.api.transitionOnlineOrder(o.id,action,body).pipe(takeUntilDestroyed(this.destroy)).subscribe({
      next:updated=>{this.selected.set(updated);this.action.set(null);this.busy.set(false);this.load();},
      error:e=>{this.busy.set(false);this.detailError.set(message(e));}
    });
  }
}
