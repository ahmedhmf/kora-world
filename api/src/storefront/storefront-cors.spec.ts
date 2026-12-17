import { storefrontCorsOptions } from './storefront-cors';
describe('Storefront CORS isolation',()=>{
  const path='/storefront/v1/products/derby';
  const env={NODE_ENV:'production'};
  it('allows the exact storefront hosts without credentials',()=>{
    for(const origin of ['https://korafc.com','https://www.korafc.com'])expect(storefrontCorsOptions(path,origin,env)).toEqual({origin:true,credentials:false,methods:['GET','HEAD','OPTIONS']});
  });
  it('does not allow lookalike domains, wildcard or production localhost',()=>{
    for(const origin of ['https://korafc.com.example.invalid','https://www.korafc.com.evil.invalid','http://localhost:4200'])expect(storefrontCorsOptions(path,origin,env)?.origin).toBe(false);
    expect(storefrontCorsOptions(path,'https://evil.invalid',{...env,COMMERCE_STOREFRONT_ORIGINS:'*'})?.origin).toBe(false);
  });
  it('allows checkout POST without credentials only from storefront origins',()=>{
    expect(storefrontCorsOptions('/storefront/v1/checkout/order','https://korafc.com',env)).toEqual({origin:true,credentials:false,methods:['GET','HEAD','POST','OPTIONS']});
    expect(storefrontCorsOptions('/storefront/v1/checkout/order','https://evil.invalid',env)?.origin).toBe(false);
  });
  it('keeps staff routes on their existing CORS policy',()=>{
    expect(storefrontCorsOptions('/online-orders','https://korafc.com',env)).toBeNull();
    expect(storefrontCorsOptions('/storefront/v1/products-other','https://korafc.com',env)).toBeNull();
    expect(storefrontCorsOptions('/STOREFRONT/v1/PRODUCTS','https://korafc.com',env)?.credentials).toBe(false);
  });
});
