import { ComponentFixture, TestBed } from '@angular/core/testing';
import { signal } from '@angular/core';
import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { AuthService } from '../../core/services/auth.service';
import { B2bPrice, RetailPrice, formatPriceMinor, parsePriceMinor } from '../../core/models/commerce-pricing.model';
import { CommercePricingComponent } from './commerce-pricing.component';

const base = 'http://localhost:3000';
const retail: RetailPrice = {
  priceListId: 1, code: 'EG-RETAIL-EGP', name: 'Egypt retail', marketCode: 'EG',
  currency: 'EGP', minorUnitExponent: 2, taxTreatment: 'inclusive', amountMinor: null,
  updatedAt: null, priceReady: false,
};
const b2bBase = { ...retail, priceListId: 2, code: 'EG-B2B-EGP', name: 'Egypt B2B', amountMinor: null };
const b2b: B2bPrice[] = [
  { ...b2bBase, tier: '50_plus', minimumQuantity: 50, manualOnly: false },
  { ...b2bBase, tier: '100_plus', minimumQuantity: 100, manualOnly: false },
  { ...b2bBase, tier: 'bulk', minimumQuantity: null, manualOnly: true },
];

describe('Commerce money conversion', () => {
  it('converts exact decimal strings without float rounding', () => {
    expect(parsePriceMinor('3199.01', 2)).toBe(319901);
    expect(parsePriceMinor('0.01', 2)).toBe(1);
    expect(parsePriceMinor('21474836.47', 2)).toBe(2147483647);
    expect(parsePriceMinor('1', 0)).toBe(1);
    expect(parsePriceMinor('1.001', 3)).toBe(1001);
    expect(formatPriceMinor(319901, 2)).toBe('3199.01');
    expect(formatPriceMinor(1, 2)).toBe('0.01');
    expect(formatPriceMinor(null, 2)).toBe('');
  });

  it.each(['', '0', '-1', '1.001', '1e3', '2,000', 'abc', '21474836.48'])('rejects invalid EGP amount %s', value => {
    expect(parsePriceMinor(value, 2)).toBeNull();
  });
});

describe('Commerce pricing product panel', () => {
  let fixture: ComponentFixture<CommercePricingComponent>;
  let http: HttpTestingController;
  const user = signal<{role: string} | null>({ role: 'admin' });

  beforeEach(() => {
    user.set({ role: 'admin' });
    TestBed.configureTestingModule({
      imports: [CommercePricingComponent],
      providers: [
        provideHttpClient(), provideHttpClientTesting(),
        { provide: AuthService, useValue: { currentUser: user } },
      ],
    });
    http = TestBed.inject(HttpTestingController);
  });

  afterEach(() => {
    fixture?.destroy();
    http.verify();
  });

  function mount(editable = true, active = true): void {
    fixture = TestBed.createComponent(CommercePricingComponent);
    fixture.componentRef.setInput('productId', 7);
    fixture.componentRef.setInput('editable', editable);
    fixture.componentRef.setInput('active', active);
    fixture.detectChanges();
  }

  function flushPrices(id = 7, retailPrice = retail): void {
    const retailReq = http.expectOne(base + '/products/' + id + '/retail-prices');
    expect(retailReq.request.method).toBe('GET');
    retailReq.flush([retailPrice]);
    const wholesaleReq = http.expectOne(base + '/products/' + id + '/b2b-prices');
    expect(wholesaleReq.request.method).toBe('GET');
    wholesaleReq.flush(b2b);
    fixture.detectChanges();
  }

  function enter(key: string, value: string): void {
    const input = fixture.nativeElement.querySelector('#commerce-' + key) as HTMLInputElement;
    input.value = value;
    input.dispatchEvent(new Event('input'));
    fixture.detectChanges();
  }

  it('shows four distinct unconfigured prices, including manual-only bulk', () => {
    mount();
    flushPrices();
    expect(fixture.nativeElement.querySelectorAll('input').length).toBe(4);
    expect(fixture.nativeElement.textContent).toContain('No minimum quantity');
    expect(fixture.nativeElement.textContent).toContain('B2B · Internal only');
    expect(fixture.nativeElement.textContent).toContain('Not configured');
  });

  it('updates retail independently using exact minor units and displays returned price', () => {
    mount();
    flushPrices();
    enter('retail-1', '3199.01');
    const button = fixture.nativeElement.querySelector('#commerce-retail-1').closest('.space-y-2').querySelector('button') as HTMLButtonElement;
    expect(button.disabled).toBe(false);
    button.click();
    const req = http.expectOne(base + '/products/7/retail-prices/1');
    expect(req.request.method).toBe('PUT');
    expect(req.request.body).toEqual({ amountMinor: 319901 });
    req.flush({ ...retail, amountMinor: 319901, priceReady: true });
    fixture.detectChanges();
    expect(fixture.nativeElement.textContent).toContain('Price saved.');
    expect(fixture.nativeElement.textContent).toContain('Retail price configured');
    expect(fixture.componentInstance.b2bRows().every(row => row.price.amountMinor === null)).toBe(true);
  });

  it.each(['50_plus', '100_plus', 'bulk'] as const)('saves only the chosen B2B tier %s', tier => {
    mount();
    flushPrices();
    enter(tier + '-2', '2500');
    fixture.componentInstance.save(tier + '-2');
    const req = http.expectOne(base + '/products/7/b2b-prices/2/' + tier);
    expect(req.request.method).toBe('PUT');
    expect(req.request.body).toEqual({ amountMinor: 250000 });
    req.flush({ ...b2b.find(p => p.tier === tier), amountMinor: 250000 });
    fixture.detectChanges();
    expect(fixture.componentInstance.retailRows()[0].price.amountMinor).toBeNull();
    expect(fixture.componentInstance.b2bRows().filter(row => row.price.amountMinor !== null).length).toBe(1);
  });

  it('rejects invalid edits and preserves a draft after a failed save', () => {
    mount();
    flushPrices();
    enter('bulk-2', '1.001');
    fixture.componentInstance.save('bulk-2');
    http.expectNone(base + '/products/7/b2b-prices/2/bulk');
    enter('bulk-2', '2400');
    fixture.componentInstance.save('bulk-2');
    http.expectOne(base + '/products/7/b2b-prices/2/bulk').flush({}, { status: 500, statusText: 'Error' });
    fixture.detectChanges();
    expect(fixture.nativeElement.textContent).toContain('Price could not be saved');
    expect(fixture.componentInstance.b2bRows().find(row => row.kind === 'bulk')?.draft).toBe('2400');
  });

  it('renders existing prices without inputs on read-only and inactive screens', () => {
    mount(false);
    flushPrices(7, { ...retail, amountMinor: 319900, priceReady: true });
    expect(fixture.nativeElement.textContent).toContain('3199.00 EGP');
    expect(fixture.nativeElement.querySelectorAll('input').length).toBe(0);
    fixture.componentRef.setInput('editable', true);
    fixture.componentRef.setInput('active', false);
    fixture.detectChanges();
    expect(fixture.nativeElement.querySelectorAll('input').length).toBe(0);
    expect(fixture.nativeElement.textContent).toContain('Inactive product');
  });

  it.each(['supplier', 'accountant', 'unknown'])('does not request or display pricing for %s', role => {
    user.set({ role });
    mount();
    http.expectNone(base + '/products/7/retail-prices');
    http.expectNone(base + '/products/7/b2b-prices');
    expect(fixture.nativeElement.textContent.trim()).toBe('');
  });

  it('reloads a different product, discarding the previous product’s drafts', () => {
    mount();
    flushPrices();
    enter('retail-1', '1000');
    fixture.componentRef.setInput('productId', 8);
    fixture.detectChanges();
    flushPrices(8);
    expect(fixture.componentInstance.retailRows()[0].draft).toBe('');
  });

  it('prefills only missing target prices from the source as independent drafts', () => {
    fixture = TestBed.createComponent(CommercePricingComponent);
    fixture.componentRef.setInput('productId', 8);
    fixture.componentRef.setInput('editable', true);
    fixture.componentRef.setInput('draftSourceId', 7);
    fixture.detectChanges();
    http.expectOne(base + '/products/7/retail-prices').flush([{ ...retail, amountMinor: 319900 }]);
    http.expectOne(base + '/products/7/b2b-prices').flush(b2b.map((p, i) => ({ ...p, amountMinor: 250000 - i * 10000 })));
    http.expectOne(base + '/products/8/retail-prices').flush([{ ...retail, amountMinor: 299900 }]);
    http.expectOne(base + '/products/8/b2b-prices').flush(b2b);
    fixture.detectChanges();
    const component = fixture.componentInstance;
    expect(component.retailRows()[0].draft).toBe('2999.00');
    expect(component.b2bRows().map(r => r.draft)).toEqual(['2500.00', '2400.00', '2300.00']);
    expect(component.b2bRows().every(r => r.price.amountMinor === null)).toBe(true);
    http.expectNone(req => req.method === 'PUT');
    component.saveDrafts();
    for (const [i, price] of b2b.entries()) {
      const req = http.expectOne(base + '/products/8/b2b-prices/2/' + price.tier);
      expect(req.request.body).toEqual({ amountMinor: 250000 - i * 10000 });
      req.flush({ ...price, amountMinor: 250000 - i * 10000 });
    }
    http.expectNone(req => req.method === 'PUT');
  });

  it('shows a retry on load failure and reloads both price sources', () => {
    mount();
    const retailReq = http.expectOne(base + '/products/7/retail-prices');
    const b2bReq = http.expectOne(base + '/products/7/b2b-prices');
    b2bReq.flush(b2b);
    retailReq.flush({}, { status: 403, statusText: 'Forbidden' });
    fixture.detectChanges();
    expect(fixture.nativeElement.textContent).toContain('Could not load commerce prices');
    (fixture.nativeElement.querySelector('button') as HTMLButtonElement).click();
    flushPrices();
    expect(fixture.nativeElement.querySelectorAll('input').length).toBe(4);
  });
});
