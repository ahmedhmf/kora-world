import { parseCatalogQuery, publicGtin } from './storefront.service';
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
