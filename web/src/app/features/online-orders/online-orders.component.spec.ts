import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { signal } from '@angular/core';
import { of } from 'rxjs';
import { OnlineOrdersComponent } from './online-orders.component';
import { ApiService } from '../../core/services/api.service';
import { AuthService } from '../../core/services/auth.service';
import { OnlineOrder } from '../../core/models/online-order.model';

const order:OnlineOrder={id:1,orderNumber:'KORA-0000001',customerName:'Fixture',currency:'EGP',totalMinor:10000,paymentStatus:'pending',status:'awaiting_payment',
  createdAt:'2026-12-17T10:00:00Z',expiresAt:'2026-12-17T10:15:00Z',updatedAt:'2026-12-17T10:00:00Z',customerPhone:'01000000000',customerEmail:null,
  shippingAddress:'Test',shippingCity:'Cairo',shippingGovernorate:'Cairo',shippingCountry:'EG',subtotalMinor:10000,shippingMinor:0,
  paymentReference:null,refundReference:null,cancelReason:null,reservationReference:'order:fixture',lines:[],history:[],locations:[]};
describe('Online Orders screen',()=>{
  let api:{getOnlineOrders:ReturnType<typeof vi.fn>;getOnlineOrder:ReturnType<typeof vi.fn>;transitionOnlineOrder:ReturnType<typeof vi.fn>};
  const user=signal({role:'admin'});
  beforeEach(()=>{
    user.set({role:'admin'});
    api={getOnlineOrders:vi.fn(()=>of({orders:[order],nextBefore:null})),getOnlineOrder:vi.fn(()=>of(order)),
      transitionOnlineOrder:vi.fn(()=>of({...order,status:'confirmed',paymentStatus:'paid'}))};
    TestBed.configureTestingModule({imports:[OnlineOrdersComponent],providers:[provideRouter([]),{provide:ApiService,useValue:api},{provide:AuthService,useValue:{currentUser:user}}]});
  });
  it('lists orders, shows selected detail, and requires exact payment amount',()=>{
    const fixture=TestBed.createComponent(OnlineOrdersComponent);fixture.detectChanges();
    const c=fixture.componentInstance;c.select(1);fixture.detectChanges();
    expect(fixture.nativeElement.textContent).toContain('KORA-0000001');
    expect(fixture.nativeElement.textContent).toContain('Record payment');
    c.begin('confirm');c.actionReference='test';c.actionAmount=99;c.acknowledged=true;c.submitAction();
    expect(api.transitionOnlineOrder).not.toHaveBeenCalled();
    c.actionAmount=100;c.submitAction();
    expect(api.transitionOnlineOrder).toHaveBeenCalledWith(1,'confirm',{reference:'test',amountMinor:10000});
    expect(c.selected()?.status).toBe('confirmed');
    fixture.destroy();
  });
  it('requires courier tracking and explicit return inspection outcome',()=>{
    const fixture=TestBed.createComponent(OnlineOrdersComponent);fixture.detectChanges();
    const c=fixture.componentInstance;c.selected.set({...order,status:'confirmed',paymentMethod:'cod',shipmentStatus:'packed',shippingWorkflow:true});
    c.begin('dispatch');c.acknowledged=true;c.submitAction();
    expect(api.transitionOnlineOrder).not.toHaveBeenCalled();
    c.courier='Fixture';c.trackingNumber='ABC';c.submitAction();
    expect(api.transitionOnlineOrder).toHaveBeenLastCalledWith(1,'dispatch',{courier:'Fixture',trackingNumber:'ABC'});
    c.selected.set({...order,status:'fulfilled',paymentMethod:'cod',shipmentStatus:'failed'});
    c.begin('return');c.acknowledged=true;c.actionReason='Inspected';c.submitAction();
    expect(api.transitionOnlineOrder).toHaveBeenCalledTimes(1);
    c.restockChoice='yes';c.submitAction();
    expect(api.transitionOnlineOrder).toHaveBeenLastCalledWith(1,'return',{reason:'Inspected',restock:true});
    fixture.destroy();
  });
  it('does not expose payment actions to employees',()=>{
    user.set({role:'employee'});
    const fixture=TestBed.createComponent(OnlineOrdersComponent);fixture.detectChanges();
    fixture.componentInstance.select(1);fixture.detectChanges();
    expect(fixture.nativeElement.textContent).not.toContain('Record payment');
    expect(fixture.nativeElement.textContent).toContain('Cancel order');
    fixture.destroy();
  });
});
