import { TestBed } from '@angular/core/testing';
import { ActivatedRoute, Router, convertToParamMap } from '@angular/router';
import { of } from 'rxjs';
import { vi } from 'vitest';
import { ProductFormComponent } from './product-form.component';
import { ProductsStore } from '../../store/products.store';
import { SuppliersStore } from '../../store/suppliers.store';
import { ApiService } from '../../core/services/api.service';
import { AuthService } from '../../core/services/auth.service';
import { DropdownOptionsService } from '../../core/services/dropdown-options.service';

describe('Product variant prefill', () => {
  it('copies editable source information without copying SKU identity, barcode or legacy prices', () => {
    const source = {
      id: 7, isActive: true, supplierId: 2, articleNumber: 'SOURCE', name: 'Derby',
      category: 'football', size: '5', description: 'Match ball', unitPrice: 15,
      landingPrice: 25, currency: 'USD', moq: 50, weightKg: 0.43, collection: 'SS',
      year: 2026, pricepoint: 'Competition', onePcPrice: 100, bulkPrice: 80,
      imagePath: 'image.webp', imageName: 'Photo', images: [{ path: 'image.webp', name: 'Photo' }],
      techPackPath: 'spec.pdf', techPackName: 'Spec', graphicLogoPath: 'logo.svg',
      construction: { Backing: 'Custom backing', Circumference: 'Custom circumference', Pressure: 'Custom pressure',
        PackagingSpecs: { unitsPerCarton: 10, barcodeEan: '12345', barcodeEanFile: { path: 'barcode.png', name: 'Barcode' } },
        QualitySpecs: { referenceStandard: 'Custom standard' } },
    };
    const createProductVariant = vi.fn((_id: number, _request: unknown) => of({ id: 8 }));
    const navigate = vi.fn();
    TestBed.configureTestingModule({
      imports: [ProductFormComponent],
      providers: [
        { provide: ProductsStore, useValue: {} },
        { provide: SuppliersStore, useValue: { setSuppliers: vi.fn() } },
        { provide: AuthService, useValue: { currentUser: () => ({ role: 'admin' }) } },
        { provide: ActivatedRoute, useValue: {
          params: of({}), queryParams: of({ variantOf: '7' }),
          snapshot: { queryParamMap: convertToParamMap({ variantOf: '7' }) },
        } },
        { provide: Router, useValue: { navigate } },
        { provide: DropdownOptionsService, useValue: { getOptions: () => of([]) } },
        { provide: ApiService, useValue: {
          getSuppliers: () => of([]), getProduct: () => of(source),
          getProductGroupMembership: () => of({ groupId: 3, groupName: 'Derby family', colorLabel: 'White' }),
          getProductNextCounter: () => of({ counter: 2 }), createProductVariant,
        } },
      ],
    }).overrideComponent(ProductFormComponent, { set: { template: '' } });
    const fixture = TestBed.createComponent(ProductFormComponent);
    fixture.detectChanges();
    const component = fixture.componentInstance;
    expect(component.form).toMatchObject({
      name: 'Derby', supplierId: 2, description: 'Match ball', unitPrice: 15, landingPrice: 25,
      currency: 'USD', moq: 50, weightKg: 0.43, size: '5', articleNumber: '', techPackPath: 'spec.pdf',
    });
    expect(component.variantColor).toBe('White');
    expect(component.ballConstruction.circumference).toBe('Custom circumference');
    expect(component.packagingSpecs.barcodeEan).toBe('');
    expect(component.packagingSpecs.barcodeEanFile.path).toBe('');
    component.removeProductPhoto(0);
    expect(source.images).toHaveLength(1);
    component.form.size = '4';
    component.onSizeChange();
    expect(component.ballConstruction.pressure).toBe('Custom pressure');
    expect(component.ballConstruction.circumference).toBe('63–66 cm');
    component.submit();
    expect(createProductVariant).toHaveBeenCalledOnce();
    const [, request] = createProductVariant.mock.calls[0] as unknown as [number, {product: Record<string, any>}];
    expect(request.product).toMatchObject({
      unitPrice: 15, size: '4', construction: { Backing: 'Custom backing', PackagingSpecs: { unitsPerCarton: 10 },
        QualitySpecs: { referenceStandard: 'Custom standard' } },
    });
    expect(request.product).not.toHaveProperty('articleNumber');
    expect(request.product).not.toHaveProperty('onePcPrice');
    expect(request.product).not.toHaveProperty('bulkPrice');
    expect(request.product['construction']['PackagingSpecs']).not.toHaveProperty('barcodeEan');
    expect(request.product['construction']['PackagingSpecs']).not.toHaveProperty('barcodeEanFile');
    expect(navigate).toHaveBeenCalledWith(['/products', 8, 'edit'], { queryParams: { copyPricesFrom: 7 } });
    fixture.destroy();
  });
});
