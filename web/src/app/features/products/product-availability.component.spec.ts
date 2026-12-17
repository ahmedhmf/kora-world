import { ComponentFixture, TestBed } from '@angular/core/testing';
import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { ProductAvailabilityComponent } from './product-availability.component';
import { ProductAvailability } from '../../core/models/warehouse.model';

const base = 'http://localhost:3000/warehouses/products/';
const snapshot: ProductAvailability = {
  productId:7,isActive:true,asOf:'2026-12-17T10:00:00Z',
  totals:{physical:100,excluded:15,eventProtected:20,available:65,eventShortfall:0},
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
