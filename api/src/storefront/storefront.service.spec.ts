import { parseCatalogQuery, publicGtin, StorefrontService } from './storefront.service';
describe('Storefront catalog query',()=>{
  it('uses a bounded default and supports explicit public filters',()=>{
    expect(parseCatalogQuery({})).toEqual({locale:'en',category:null,featured:null,limit:12,cursor:null});
    expect(parseCatalogQuery({locale:'ar',category:'handball',featured:'false',limit:'24'})).toMatchObject({locale:'ar',category:'handball',featured:false,limit:24});
  });
  it.each([{limit:'0'},{limit:'25'},{limit:'1.0'},{limit:['1','2']},{locale:'fr'},{category:'private'},{featured:'1'},{cursor:'bad'},{warehouse:'1'}])('rejects invalid filters %p',query=>{
    expect(()=>parseCatalogQuery(query)).toThrow();
  });
  it('validates keyset cursor fields',()=>{
    const encode=(value:object)=>Buffer.from(JSON.stringify(value)).toString('base64url');
    expect(parseCatalogQuery({cursor:encode({featuredRank:0,sortOrder:5,id:20})}).cursor).toEqual({featuredRank:0,sortOrder:5,id:20});
    expect(()=>parseCatalogQuery({cursor:encode({featuredRank:2,sortOrder:5,id:20})})).toThrow();
    expect(()=>parseCatalogQuery({cursor:encode({featuredRank:0,sortOrder:-1,id:20})})).toThrow();
  });
});

describe('Public GTIN projection',()=>{
  it('preserves assigned digit strings and leading zeros, checks the GS1 check digit',()=>{
    expect(publicGtin('4006381333931')).toBe('4006381333931');
    expect(publicGtin('04006381333931')).toBe('04006381333931');
    for(const code of [null,4006381333931,'4006381333932','00000000','private'])expect(publicGtin(code)).toBeNull();
  });
});

describe('Public SKU purchasable quantities',()=>{
  it('returns only orderable stock per published variant, capped at 20, from the warehouse snapshot',async()=>{
    const old=process.env.COMMERCE_STOREFRONT_ENABLED;
    process.env.COMMERCE_STOREFRONT_ENABLED='true';
    try {
      const m={query:jest.fn().mockResolvedValue([])};
      const db={transaction:jest.fn().mockImplementation((_level,cb)=>cb(m))};
      const image={id:'11111111-1111-4111-8111-111111111111',primary:true,alt:'Model',width:100,height:100};
      const listings={publishedProjectionInTransaction:jest.fn().mockResolvedValue({slug:'fixture',variants:[1,2,3,4].map(productId=>({productId,price:{amountMinor:100},...(productId===1?{mediaIds:[image.id,'not-approved']}:{})})),media:[image]})};
      const warehouse={onlineStockQuantities:jest.fn().mockResolvedValue(new Map([[1,2],[2,0],[3,80]]))};
      const service=new StorefrontService(db as any,listings as any,warehouse as any);
      const result=await service.product('fixture','en');
      expect(warehouse.onlineStockQuantities).toHaveBeenCalledWith(m,[1,2,3,4]);
      expect(result.variants.map(v=>[v.maxOrderQuantity,v.availability])).toEqual([[2,'in_stock'],[0,'out_of_stock'],[20,'in_stock'],[0,'out_of_stock']]);
      expect(result.variants[0].media).toEqual([{...image,path:'/storefront/v1/products/fixture/media/'+image.id}]);
      expect(result.variants[1].media).toBeUndefined();
    } finally {if(old===undefined)delete process.env.COMMERCE_STOREFRONT_ENABLED;else process.env.COMMERCE_STOREFRONT_ENABLED=old;}
  });
});
