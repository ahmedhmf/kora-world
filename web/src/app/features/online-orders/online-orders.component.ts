import { Component, DestroyRef, OnInit, inject, signal, computed } from '@angular/core';
import { CurrencyPipe, DatePipe } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { Subscription } from 'rxjs';
import { ApiService } from '../../core/services/api.service';
import { AuthService } from '../../core/services/auth.service';
import { Product } from '../../core/models/product.model';
import { OnlineOrder, OnlineOrderInput, OrderAction, OrderSummary } from '../../core/models/online-order.model';

type DraftLine=OnlineOrderInput['items'][number]&{label:string};
const emptyCustomer=()=>({customerName:'',customerPhone:'',customerEmail:'',shippingAddress:'',shippingCity:'',shippingGovernorate:''});
const money=(value:number|null):number|null=>{
  if(value===null||!Number.isFinite(value)||value<0)return null;
  const rounded=Math.round(value*100);
  return Math.abs(value*100-rounded)<0.00001&&rounded<=2147483647?rounded:null;
};
const message=(err:{error?:{message?:unknown}})=>typeof err?.error?.message==='string'?err.error.message:'Request failed. Refresh and retry.';
@Component({
  selector:'app-online-orders',standalone:true,imports:[FormsModule,CurrencyPipe,DatePipe],
  templateUrl:'./online-orders.component.html',
})
export class OnlineOrdersComponent implements OnInit {
  private api=inject(ApiService);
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
  filter='';
  customer=emptyCustomer();
  shippingAmount:number|null=0;
  productId:number|null=null;
  quantity:number|null=1;
  requestKey='';
  actionReference='';
  actionAmount:number|null=null;
  actionReason='';
  acknowledged=false;
  ngOnInit(){this.load();}
  statusLabel(value:string){return this.statuses.find(s=>s.value===value)?.label??value;}
  paymentLabel(value:string){return value==='pending'?'Not paid':value==='paid'?'Paid':'Refund recorded';}
  load(more=false){
    const before=more?this.nextBefore():null;
    if(more&&!before)return;
    this.listRequest?.unsubscribe();
    this.loading.set(true);this.error.set('');
    if(!more){this.orders.set([]);this.nextBefore.set(null);}
    this.listRequest=this.api.getOnlineOrders(this.filter,before??undefined).pipe(takeUntilDestroyed(this.destroy)).subscribe({
      next:r=>{this.orders.set(more?[...this.orders(),...r.orders]:r.orders);this.nextBefore.set(r.nextBefore);this.loading.set(false);},
      error:e=>{this.error.set(message(e));this.loading.set(false);}
    });
  }
  select(id:number){
    if(this.busy())return;
    this.detailRequest?.unsubscribe();this.selected.set(null);this.action.set(null);this.detailError.set('');this.detailLoading.set(true);
    this.detailRequest=this.api.getOnlineOrder(id).pipe(takeUntilDestroyed(this.destroy)).subscribe({
      next:r=>{this.selected.set(r);this.detailLoading.set(false);},error:e=>{this.detailError.set(message(e));this.detailLoading.set(false);}
    });
  }
  start(){
    if(this.busy())return;
    this.creating.set(true);this.formError.set('');this.customer=emptyCustomer();this.shippingAmount=0;this.lines.set([]);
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
    const shipping=this.shippingMinor();
    if(shipping===null||!this.lines().length||this.subtotal()+shipping>2147483647){this.formError.set('Add valid products and a shipping amount with at most two decimal places.');return;}
    this.detailRequest?.unsubscribe();this.detailLoading.set(false);
    this.busy.set(true);this.formError.set('');
    const dto:OnlineOrderInput={...this.customer,requestKey:this.requestKey,shippingMinor:shipping,
      items:this.lines().map(({label,...line})=>line)};
    this.api.createOnlineOrder(dto).pipe(takeUntilDestroyed(this.destroy)).subscribe({
      next:o=>{this.busy.set(false);this.closeForm();this.selected.set(o);this.action.set(null);this.detailError.set('');this.load();},
      error:e=>{this.busy.set(false);this.formError.set(message(e));}
    });
  }
  begin(action:OrderAction){this.action.set(action);this.actionReference='';this.actionAmount=null;this.actionReason='';this.acknowledged=false;this.detailError.set('');}
  submitAction(){
    const o=this.selected(),action=this.action();
    if(!o||!action||!this.acknowledged||this.busy())return;
    const body:Record<string,unknown>={};
    if(action==='confirm'||action==='refund-cancel'){
      const amount=money(this.actionAmount);
      if(amount!==o.totalMinor||!this.actionReference.trim()){this.detailError.set('Enter verified external reference and the exact order total.');return;}
      body['reference']=this.actionReference;body['amountMinor']=amount;
    }
    if(action==='cancel'||action==='refund-cancel'){
      if(!this.actionReason.trim()){this.detailError.set('Enter a cancellation reason.');return;}body['reason']=this.actionReason;
    }
    this.busy.set(true);this.detailError.set('');
    this.api.transitionOnlineOrder(o.id,action,body).pipe(takeUntilDestroyed(this.destroy)).subscribe({
      next:updated=>{this.selected.set(updated);this.action.set(null);this.busy.set(false);this.load();},
      error:e=>{this.busy.set(false);this.detailError.set(message(e));}
    });
  }
}
