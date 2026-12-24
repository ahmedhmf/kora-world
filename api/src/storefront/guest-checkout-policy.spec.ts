import { bearerToken, normalizePhone, orderInput, quoteInput } from './guest-checkout-policy';
describe('Guest checkout input boundaries',()=>{
  const item={slug:'derby',productId:4,quantity:1};
  const order={items:[{...item,expectedUnitPriceMinor:319900}],governorate:'Cairo',customerName:'Test Customer',
    customerPhone:'01012345678',shippingAddress:'10 fixture street',shippingCity:'Cairo',paymentMethod:'cod',expectedShippingMinor:5000};
  it('normalizes equivalent phone formats to a single abuse limit key',()=>{
    for(const n of ['01012345678','+20 1012345678','00201012345678'])expect(normalizePhone(n)).toBe('+201012345678');
    expect(()=>normalizePhone('+49123456')).toThrow();
  });
  it('limits retail cart size and rejects duplicates and injected price fields',()=>{
    expect(quoteInput({items:[item],governorate:'Cairo'}).items).toHaveLength(1);
    expect(()=>quoteInput({items:[item,item],governorate:'Cairo'})).toThrow();
    expect(()=>quoteInput({items:[{...item,quantity:21}],governorate:'Cairo'})).toThrow();
    expect(()=>quoteInput({items:[{...item,price:1}],governorate:'Cairo'})).toThrow();
    expect(()=>quoteInput({items:[item],governorate:'Cairo',shippingMinor:0})).toThrow();
  });
  it('requires explicit expected amounts and disallows staff-only fields',()=>{
    expect(orderInput(order)).toMatchObject({paymentMethod:'cod',expectedShippingMinor:5000,customerPhone:'+201012345678'});
    expect(()=>orderInput({...order,paymentMethod:'prepaid'})).toThrow('Email is required');
    expect(()=>orderInput({...order,shippingMode:'manual'})).toThrow();
    expect(()=>orderInput({...order,items:[item]})).toThrow();
    expect(()=>orderInput({...order,shippingAddress:'x'})).toThrow();
  });
  it('requires a reviewed expected discount with a valid code and rejects client rate injection',()=>{
    expect(quoteInput({items:[item],governorate:'Cairo',affiliateCode:'derby-10'}).affiliateCode).toBe('DERBY-10');
    expect(orderInput({...order,affiliateCode:'derby-10',expectedDiscountMinor:100}).expectedDiscountMinor).toBe(100);
    expect(()=>orderInput({...order,affiliateCode:'derby-10'})).toThrow();
    expect(()=>orderInput({...order,expectedDiscountMinor:100})).toThrow();
    expect(()=>orderInput({...order,discountBps:1000})).toThrow();
  });
  it('requires explicit promotion quote and prevents stacking with referral',()=>{
    expect(quoteInput({items:[item],governorate:'Cairo',promotionMode:true,promotionCode:'launch'})).toMatchObject({promotionMode:true,promotionCode:'LAUNCH'});
    expect(orderInput({...order,promotionMode:true,expectedPromotionKey:'1:2',expectedDiscountMinor:100})).toMatchObject({expectedPromotionKey:'1:2',expectedDiscountMinor:100});
    expect(()=>orderInput({...order,promotionMode:true,expectedDiscountMinor:100})).toThrow();
    expect(()=>orderInput({...order,promotionMode:true,affiliateCode:'DERBY',expectedPromotionKey:'1:2',expectedDiscountMinor:100})).toThrow();
    expect(()=>quoteInput({items:[item],governorate:'Cairo',promotionCode:'LAUNCH'})).toThrow();
  });
  it('accepts only a well-formed bearer token',()=>{
    expect(bearerToken('Bearer '+'a'.repeat(43))).toBe('a'.repeat(43));
    expect(()=>bearerToken('Bearer short')).toThrow();
  });
});

