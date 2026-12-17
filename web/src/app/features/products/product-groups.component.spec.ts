import { ComponentFixture, TestBed } from '@angular/core/testing';
import { signal } from '@angular/core';
import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { provideRouter } from '@angular/router';
import { vi } from 'vitest';
import { AuthService } from '../../core/services/auth.service';
import { DialogService } from '../../core/services/dialog.service';
import { ProductGroupCandidate, ProductGroupDetail, ProductGroupSummary } from '../../core/models/commerce-groups.model';
import { ProductGroupsComponent } from './product-groups.component';

const base = 'http://localhost:3000/product-groups';
const g: ProductGroupSummary = { id: 1, name: 'Sample Derby', variantCount: 0, createdAt: '', updatedAt: '' };
const g2: ProductGroupSummary = { ...g, id: 2, name: 'Sample Other' };
const sku: ProductGroupCandidate = {
  productId: 7, articleNumber: 'SAMPLE-7', name: 'Sample variant', category: 'football', productSize: '5',
  groupId: null, groupName: null, sizeLabel: null, colorLabel: null,
};
const detail: ProductGroupDetail = { ...g, variants: [] };

describe('Product groups UI', () => {
  let fixture: ComponentFixture<ProductGroupsComponent>;
  let http: HttpTestingController;
  const user = signal({ role: 'admin' });
  const confirm = vi.fn(async () => true);

  beforeEach(() => {
    user.set({ role: 'admin' });
    confirm.mockClear();
    confirm.mockResolvedValue(true);
    TestBed.configureTestingModule({
      imports: [ProductGroupsComponent],
      providers: [
        provideHttpClient(), provideHttpClientTesting(), provideRouter([]),
        { provide: AuthService, useValue: { currentUser: user } },
        { provide: DialogService, useValue: { confirm } },
      ],
    });
    http = TestBed.inject(HttpTestingController);
  });

  afterEach(() => { fixture?.destroy(); http.verify(); });

  function mount(): void {
    fixture = TestBed.createComponent(ProductGroupsComponent);
    fixture.detectChanges();
  }

  function flush(candidates = [sku], group = detail, groups = [g, g2]): void {
    http.expectOne(base).flush(groups);
    http.expectOne(base + '/candidates').flush(candidates);
    http.expectOne(base + '/' + group.id).flush(group);
    fixture.detectChanges();
  }

  it('creates a group and reloads the newly created detail', () => {
    mount(); flush();
    fixture.componentInstance.newName.set('Sample New');
    fixture.componentInstance.create();
    const req = http.expectOne(base);
    expect(req.request.method).toBe('POST');
    expect(req.request.body).toEqual({ name: 'Sample New' });
    const newGroup = { ...g, id: 3, name: 'Sample New' };
    req.flush(newGroup);
    flush([sku], { ...newGroup, variants: [] }, [g, g2, newGroup]);
    expect(fixture.componentInstance.detail()?.id).toBe(3);
  });

  it('attaches an existing ungrouped product with default ERP size', async () => {
    mount(); flush();
    const component = fixture.componentInstance;
    component.choose('7');
    expect(component.attachSize()).toBe('5');
    component.attachColor.set('Red');
    await component.attach();
    const req = http.expectOne(base + '/1/variants/7');
    expect(req.request.method).toBe('PUT');
    expect(req.request.body).toEqual({ expectedGroupId: null, sizeLabel: '5', colorLabel: 'Red' });
    req.flush({});
    const variant = { ...sku, groupId: 1, sizeLabel: '5', colorLabel: 'Red', isActive: true };
    flush([{ ...sku, groupId: 1, groupName: g.name }], { ...detail, variantCount: 1, variants: [variant] });
    expect(fixture.nativeElement.textContent).toContain('SAMPLE-7');
    expect(confirm).not.toHaveBeenCalled();
  });

  it('requires confirmation to move a grouped SKU and sends the expected source group', async () => {
    mount();
    const grouped = { ...sku, groupId: 2, groupName: g2.name, sizeLabel: '4', colorLabel: 'Blue' };
    flush([grouped]);
    const component = fixture.componentInstance;
    component.choose('7');
    confirm.mockResolvedValueOnce(false);
    await component.attach();
    http.expectNone(base + '/1/variants/7');
    await component.attach();
    const req = http.expectOne(base + '/1/variants/7');
    expect(req.request.body).toEqual({ expectedGroupId: 2, sizeLabel: '4', colorLabel: 'Blue' });
    req.flush({}, { status: 409, statusText: 'Conflict' });
    fixture.detectChanges();
    expect(fixture.nativeElement.textContent).toContain('Request failed');
  });

  it('updates and detaches variant associations without changing the product', async () => {
    mount();
    const variant = { ...sku, groupId: 1, sizeLabel: '5', colorLabel: 'Red', isActive: true };
    const withVariant = { ...detail, variantCount: 1, variants: [variant] };
    flush([sku], withVariant);
    fixture.componentInstance.editDraft(7, 'colorLabel', 'White');
    fixture.componentInstance.saveVariant(variant);
    const update = http.expectOne(base + '/1/variants/7');
    expect(update.request.body).toEqual({ expectedGroupId: 1, sizeLabel: '5', colorLabel: 'White' });
    update.flush({});
    flush([sku], { ...withVariant, variants: [{ ...variant, colorLabel: 'White' }] });
    await fixture.componentInstance.detach(variant);
    const remove = http.expectOne(base + '/1/variants/7');
    expect(remove.request.method).toBe('DELETE');
    remove.flush(null);
    flush();
    http.expectNone('http://localhost:3000/products/7');
  });

  it('does not fetch data for unauthorized users', () => {
    user.set({ role: 'supplier' });
    mount();
    http.expectNone(base);
    http.expectNone(base + '/candidates');
    expect(fixture.nativeElement.textContent.trim()).toBe('');
  });
});
