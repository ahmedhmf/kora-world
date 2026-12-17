import { TestBed } from '@angular/core/testing';
import { ActivatedRoute, convertToParamMap, Router, provideRouter } from '@angular/router';
import { of, Subject } from 'rxjs';
import { signal } from '@angular/core';
import { vi } from 'vitest';
import { ApiService } from '../../core/services/api.service';
import { AuthService } from '../../core/services/auth.service';
import { DropdownOptionsService } from '../../core/services/dropdown-options.service';
import { ProductsStore } from '../../store/products.store';
import { SuppliersStore } from '../../store/suppliers.store';
import { ProductFormComponent } from './product-form.component';
import { ProductGroupMembership } from '../../core/models/commerce-groups.model';
import { Product } from '../../core/models/product.model';

const source: Product = {id: 7, supplierId: 2, articleNumber: 'DERBY-5', name: 'Derby', category: 'football',
  size: '5', unitPrice: 10, currency: 'USD', collection: 'K', year: 2026, isActive: true,
  onePcPrice: 3199, bulkPrice: 2000, images: [{path:'old.png',name:'old'}]};

describe('Add Variant form', () => {
  function mount(membership: ProductGroupMembership | null) {
    const suppliers = new Subject<any[]>();
    const result = new Subject<Product>();
    const createProductVariant = vi.fn(() => result);
    const storeCreate = vi.fn();
    TestBed.configureTestingModule({
      imports: [ProductFormComponent],
      providers: [
        provideRouter([]),
        {provide: ActivatedRoute, useValue:{params:of({}),queryParams:of({variantOf:'7'}),snapshot:{queryParamMap:convertToParamMap({variantOf:'7'})}}},
        {provide: ApiService, useValue:{getSuppliers:()=>suppliers,getProduct:()=>of(source),getProductGroupMembership:()=>of(membership),
          getProductNextCounter:()=>of({counter:2}),createProductVariant}},
        {provide: AuthService,useValue:{currentUser:signal({role:'admin'})}},
        {provide: DropdownOptionsService,useValue:{getOptions:()=>of([])}},
        {provide: ProductsStore,useValue:{createProduct:storeCreate}},
        {provide: SuppliersStore,useValue:{setSuppliers:vi.fn()}},
      ],
    }).overrideComponent(ProductFormComponent,{set:{template:''}});
    const navigate = vi.spyOn(TestBed.inject(Router),'navigate').mockResolvedValue(true);
    const fixture = TestBed.createComponent(ProductFormComponent);
    fixture.detectChanges();
    suppliers.next([]); suppliers.complete();
    const c = fixture.componentInstance;
    c.form.unitPrice=12;
    c.form.size='4';
    c.variantColor='Blue';
    return {c,createProductVariant,navigate,result,storeCreate};
  }

  it('creates an independent SKU in the existing family and opens pricing only on success',()=>{
    const {c,createProductVariant,navigate,result,storeCreate}=mount({productId:7,groupId:2,groupName:'Derby',sizeLabel:'5',colorLabel:'White'});
    expect(c.variantMode()).toBe(true);
    expect(c.form.images).toEqual(source.images);
    expect(c.form.images).not.toBe(source.images);
    expect(c.form.onePcPrice).toBeUndefined();
    expect(c.form.bulkPrice).toBeUndefined();
    c.submit();
    c.submit();
    expect(createProductVariant).toHaveBeenCalledTimes(1);
    expect(createProductVariant).toHaveBeenCalledWith(7,expect.objectContaining({expectedGroupId:2,sizeLabel:'4',colorLabel:'Blue',product:expect.objectContaining({unitPrice:12,size:'4'})}));
    expect(storeCreate).not.toHaveBeenCalled();
    expect(navigate).not.toHaveBeenCalled();
    result.next({...source,id:8});
    expect(navigate).toHaveBeenCalledWith(['/products',8,'edit'], {queryParams:{copyPricesFrom:7}});
  });

  it('creates a new family for a standalone source and keeps the form on failure',()=>{
    const {c,createProductVariant,navigate,result}=mount(null);
    c.variantGroupName='Derby Family';
    c.sourceColor='White';
    c.submit();
    expect(createProductVariant).toHaveBeenCalledWith(7,expect.objectContaining({expectedGroupId:null,groupName:'Derby Family',sourceColorLabel:'White'}));
    result.error({error:{message:'This size and color combination already exists in the family'}});
    expect(c.variantSaving()).toBe(false);
    expect(c.variantError()).toContain('already exists');
    expect(navigate).not.toHaveBeenCalled();
  });
});
