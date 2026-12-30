import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { of } from 'rxjs';
import { vi } from 'vitest';
import { AnalyticsComponent, majorToMinor } from './analytics.component';
import { ApiService } from '../../core/services/api.service';
import { AuthService } from '../../core/services/auth.service';
import { AnalyticsReport } from '../../core/models/commerce-analytics.model';

const stats={orders:2,capturedOrders:1,fulfilled:1,delivered:1,cancelled:0,expired:0,failed:0,returned:0,bookedMinor:250000,discountMinor:10000,shippingMinor:20000,capturedMinor:150000,refundedMinor:10000,netMinor:140000};
const report:AnalyticsReport={
  filters:{from:'2026-12-01',to:'2026-12-30',granularity:'month',payment:'',governorate:'',lowStock:5,days:30},asOf:'2026-12-30T12:00:00Z',governorates:['Cairo'],summary:{...stats,averageCapturedOrderMinor:150000},cash:{capturedMinor:200000,refundedMinor:20000,netMinor:180000},
  trend:[{date:'2026-12-01',...stats,cashCapturedMinor:200000,cashRefundedMinor:20000,cashNetMinor:180000}],products:[],regions:[],promotions:[],
  cod:{orders:2,uncollectedOrders:1,uncollectedMinor:100000,deliveredUncollectedMinor:0,collectedMinor:150000,refundedMinor:10000,unsettledGrossMinor:150000,settledGrossMinor:0,settlementFeesMinor:0,settledNetMinor:0},
  returns:{cases:1,requested:0,approved:0,rejected:0,inspected:0,completed:1,exchanges:0,requestedUnits:1,inspectedUnits:1,saleableUnits:1,damagedUnits:0,discardedUnits:0,legacyReturnedOrders:0,refundedOrders:1,refundMinor:10000,shippingRefundMinor:0,reasons:[]},
  inventory:{items:[{productId:7,name:'Derby',article:'001',size:'5',color:'White',allocated:4,held:4,available:0,listed:true,shippedUnits:1,daysCover:0,status:'out'}],skus:1,available:0,held:4,low:0,out:1},
  profitability:null,
};
describe('Commerce analytics dashboard',()=>{
  it('displays real response, changes cash basis, and filters current stock; staff cannot edit costs',()=>{
    const api={getCommerceAnalytics:vi.fn().mockReturnValue(of(report))};
    TestBed.configureTestingModule({imports:[AnalyticsComponent],providers:[provideRouter([]),{provide:ApiService,useValue:api},{provide:AuthService,useValue:{currentUser:()=>({role:'employee'})}}]});
    const fixture=TestBed.createComponent(AnalyticsComponent);fixture.detectChanges();
    const c=fixture.componentInstance;expect(api.getCommerceAnalytics).toHaveBeenCalledTimes(1);expect(fixture.nativeElement.textContent).toContain('Verified net collections');
    expect(fixture.nativeElement.textContent).not.toContain('Cost assumptions');
    c.basis.set('cash');fixture.detectChanges();expect(fixture.nativeElement.textContent).toContain('By payment transaction date');
    c.selectTab('inventory');fixture.detectChanges();expect(fixture.nativeElement.textContent).toContain('Derby');expect(fixture.nativeElement.textContent).toContain('Out of stock');
    c.setSearch('nonexistent');fixture.detectChanges();expect(fixture.nativeElement.textContent).toContain('No matching online stock.');
    c.filters.governorate='Cairo';c.load();expect(api.getCommerceAnalytics).toHaveBeenLastCalledWith(expect.objectContaining({governorate:'Cairo'}));
  });
  it('validates exact minor unit input, distinguishing zero and unknown',()=>{expect(majorToMinor(14.55)).toBe(1455);expect(majorToMinor(null)).toBeNull();expect(majorToMinor(0)).toBe(0);expect(()=>majorToMinor(-1)).toThrow();expect(()=>majorToMinor(1.005)).toThrow();});
});
