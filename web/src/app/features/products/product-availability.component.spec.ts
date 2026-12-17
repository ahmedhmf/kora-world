import { ComponentFixture, TestBed } from '@angular/core/testing';
import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { ProductAvailabilityComponent } from './product-availability.component';
import { ProductAvailability } from '../../core/models/warehouse.model';

const base = 'http://localhost:3000/warehouses/products/';
const snapshot: ProductAvailability = {
  productId:7,isActive:true,asOf:'2026-12-17T10:00:00Z',
  totals:{physical:100,excluded:15,eventProtected:20,available:65,eventShortfall:0},
  reservation:{temporary:0,confirmed:0,held:0,onlineAvailable:0},
  allocation:{revision:0,online:0,b2b:0,retail:0,buffer:0,updatedAt:null,updatedById:null,allocated:0,unallocated:65,shortfall:0},
  warehouses:[{warehouseId:1,warehouseCode:'CAI',warehouseName:'Cairo warehouse',isActive:true,physical:100,excluded:15,eventProtected:20,available:65,eventShortfall:0}],
};

describe('Product stock availability panel',()=>{
  let fixture: ComponentFixture<ProductAvailabilityComponent>;
  let http: HttpTestingController;
  beforeEach(()=>{
    TestBed.configureTestingModule({imports:[ProductAvailabilityComponent],providers:[provideHttpClient(),provideHttpClientTesting()]});
    http=TestBed.inject(HttpTestingController);
    fixture=TestBed.createComponent(ProductAvailabilityComponent);
    fixture.componentRef.setInput('productId',7);
    fixture.detectChanges();
  });
  afterEach(()=>{fixture.destroy();http.verify();});

  it('displays the SKU-specific snapshot and warehouse breakdown',()=>{
    http.expectOne(base+'7/availability').flush(snapshot);
    fixture.detectChanges();
    const el:HTMLElement=fixture.nativeElement;
    expect(el.textContent).toContain('Available before channel allocation');
    expect(el.textContent).toContain('65');
    expect(el.textContent).toContain('Cairo warehouse');
    expect(el.textContent).toContain('Event-protected');
  });

  it('shows online hold quantities and prevents reducing allocation below held stock',()=>{
    http.expectOne(base+'7/availability').flush({...snapshot,reservation:{temporary:4,confirmed:6,held:10,onlineAvailable:15},allocation:{...snapshot.allocation,online:25,allocated:25,unallocated:40}});
    fixture.detectChanges();
    expect(fixture.nativeElement.textContent).toContain('Confirmed, awaiting fulfillment');
    const component=fixture.componentInstance;
    component.draft.set({online:9,b2b:0,retail:0,buffer:0});
    expect(component.validDraft()).toBe(false);
    component.save();http.expectNone(base+'7/allocations');
  });

  it('validates quantities and saves all four channels with the snapshot revision',()=>{
    http.expectOne(base+'7/availability').flush(snapshot);
    fixture.detectChanges();
    const component=fixture.componentInstance;
    const input=fixture.nativeElement.querySelector('input') as HTMLInputElement;
    input.value='66';input.dispatchEvent(new Event('input'));fixture.detectChanges();
    expect(component.validDraft()).toBe(false);
    component.save();http.expectNone(base+'7/allocations');
    input.value='20';input.dispatchEvent(new Event('input'));fixture.detectChanges();
    expect(component.validDraft()).toBe(true);
    component.save();
    const put=http.expectOne(base+'7/allocations');
    expect(put.request.method).toBe('PUT');
    expect(put.request.body).toEqual({expectedRevision:0,online:20,b2b:0,retail:0,buffer:0});
    put.flush({...snapshot,allocation:{...snapshot.allocation,revision:1,online:20,allocated:20,unallocated:45}});
    fixture.detectChanges();
    expect(component.dirty()).toBe(false);
    expect(fixture.nativeElement.textContent).toContain('Allocation saved');
  });

  it('shows shortage and handles competing edits without silently overwriting',()=>{
    http.expectOne(base+'7/availability').flush({...snapshot,allocation:{...snapshot.allocation,online:70,allocated:70,unallocated:0,shortfall:5,revision:2}});
    fixture.detectChanges();
    expect(fixture.nativeElement.textContent).toContain('Allocation shortfall');
    const component=fixture.componentInstance;
    component.draft.set({online:50,b2b:0,retail:0,buffer:0});
    component.save();
    http.expectOne(base+'7/allocations').flush('conflict',{status:409,statusText:'Conflict'});
    fixture.detectChanges();
    expect(fixture.nativeElement.textContent).toContain('Allocation changed in another session');
    expect(component.draft().online).toBe(50);
  });

  it('clears stale availability on a SKU change and cancels the previous request',()=>{
    const old=http.expectOne(base+'7/availability');
    fixture.componentRef.setInput('productId',8);
    fixture.detectChanges();
    expect(old.cancelled).toBe(true);
    http.expectOne(base+'8/availability').flush({...snapshot,productId:8,warehouses:[],totals:{physical:0,excluded:0,eventProtected:0,available:0,eventShortfall:0}});
    fixture.detectChanges();
    expect(fixture.nativeElement.textContent).toContain('No warehouse stock recorded');
    expect(fixture.nativeElement.textContent).not.toContain('Cairo warehouse');
  });

  it('fails visibly without displaying stale counts, and supports retry',()=>{
    http.expectOne(base+'7/availability').flush('failure',{status:500,statusText:'Server Error'});
    fixture.detectChanges();
    expect(fixture.nativeElement.textContent).toContain('Could not load availability');
    fixture.componentInstance.load();
    http.expectOne(base+'7/availability').flush({...snapshot,isActive:false,totals:{physical:100,excluded:100,eventProtected:0,available:0,eventShortfall:0}});
    fixture.detectChanges();
    expect(fixture.nativeElement.textContent).toContain('Inactive SKU');
  });
});
