import { ComponentFixture, TestBed } from '@angular/core/testing';
import { signal } from '@angular/core';
import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { provideRouter } from '@angular/router';
import { AuthService } from '../../core/services/auth.service';
import { ProductGroupDetail, ProductGroupMembership } from '../../core/models/commerce-groups.model';
import { ProductGroupMembershipComponent } from './product-group-membership.component';

const base = 'http://localhost:3000/product-groups';
const membership: ProductGroupMembership = {
  productId: 7, groupId: 2, groupName: 'Derby', sizeLabel: '5', colorLabel: 'White',
};
const family: ProductGroupDetail = {
  id: 2, name: 'Derby', variantCount: 2, createdAt: '', updatedAt: '',
  variants: [
    { productId: 7, groupId: 2, articleNumber: 'DERBY-5-W', name: 'Derby White', category: 'football', productSize: '5', sizeLabel: '5', colorLabel: 'White', isActive: true },
    { productId: 8, groupId: 2, articleNumber: 'DERBY-4-R', name: 'Derby Red', category: 'football', productSize: '4', sizeLabel: '4', colorLabel: 'Red', isActive: true },
  ],
};

describe('ERP product variants on Product Details', () => {
  let fixture: ComponentFixture<ProductGroupMembershipComponent>;
  let http: HttpTestingController;
  const user = signal({role: 'admin'});

  beforeEach(() => {
    user.set({role: 'admin'});
    TestBed.configureTestingModule({
      imports: [ProductGroupMembershipComponent],
      providers: [provideHttpClient(), provideHttpClientTesting(), provideRouter([]), {provide: AuthService, useValue: {currentUser: user}}],
    });
    http = TestBed.inject(HttpTestingController);
  });

  afterEach(() => { fixture?.destroy(); http.verify(); });

  function mount(productId = 7) {
    fixture = TestBed.createComponent(ProductGroupMembershipComponent);
    fixture.componentRef.setInput('productId', productId);
    fixture.detectChanges();
  }

  it('shows all ERP variants, including those not selected in any store listing, and links to independent pricing', () => {
    mount();
    http.expectOne(base + '/for-product/7').flush(membership);
    http.expectOne(base + '/2').flush(family);
    fixture.detectChanges();
    const el: HTMLElement = fixture.nativeElement;
    expect(el.textContent).toContain('Product Variants');
    expect(el.textContent).toContain('DERBY-5-W');
    expect(el.textContent).toContain('DERBY-4-R');
    expect(el.textContent).toContain('White');
    expect(el.textContent).toContain('Red');
    expect(el.textContent).toContain('Current SKU');
    expect(el.querySelector('a[href="/products/8"]')).not.toBeNull();
    expect(el.querySelector('a[href="/products/8/edit"]')).not.toBeNull();
    expect(el.querySelector('a[href="/products/7/edit"]')).not.toBeNull();
    expect(el.querySelector('a[href="/products/groups?groupId=2"]')).not.toBeNull();
    expect(el.querySelector('a[href="/products/new?variantOf=7"]')).not.toBeNull();
    http.expectNone('http://localhost:3000/store-listings/product/7');
  });

  it('guides standalone products to groups without requesting group detail', () => {
    mount();
    http.expectOne(base + '/for-product/7').flush(null);
    fixture.detectChanges();
    expect(fixture.nativeElement.textContent).toContain('Standalone product');
    expect(fixture.nativeElement.querySelector('a[href="/products/new?variantOf=7"]')).not.toBeNull();
    http.expectNone(base + '/2');
  });

  it('cancels the stale group request when navigating to another SKU', () => {
    mount();
    http.expectOne(base + '/for-product/7').flush(membership);
    const stale = http.expectOne(base + '/2');
    fixture.componentRef.setInput('productId', 9);
    fixture.detectChanges();
    expect(stale.cancelled).toBe(true);
    http.expectOne(base + '/for-product/9').flush(null);
    fixture.detectChanges();
    expect(fixture.nativeElement.textContent).toContain('Standalone product');
    expect(fixture.nativeElement.textContent).not.toContain('DERBY-4-R');
  });

  it('does not allow adding a variant from an inactive product', () => {
    fixture = TestBed.createComponent(ProductGroupMembershipComponent);
    fixture.componentRef.setInput('productId', 7);
    fixture.componentRef.setInput('active', false);
    fixture.detectChanges();
    http.expectOne(base + '/for-product/7').flush(null);
    fixture.detectChanges();
    expect(fixture.nativeElement.querySelector('a[href="/products/new?variantOf=7"]')).toBeNull();
  });

  it('preserves the staff-only visibility of product groups', () => {
    user.set({role: 'supplier'});
    mount();
    http.expectNone(base + '/for-product/7');
    expect(fixture.nativeElement.textContent).not.toContain('Product Variants');
  });
});
