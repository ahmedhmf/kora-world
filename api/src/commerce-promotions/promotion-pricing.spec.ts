import {discountFor,resolvePromotion,recordPromotion,Promotion} from './promotion-pricing';
import {promotionInput} from './promotions.controller';
const p:Promotion={id:1,name:'Launch',code:'LAUNCH',kind:'percent',value:1000,min_subtotal_minor:0,max_discount_minor:null,scope:'all',category:null,listing_slug:null,sku_ids:[],max_uses:null,per_phone:null,revision:1,campaign_id:null};
const lines=[{slug:'derby',category:'football',productId:1,lineTotalMinor:100000},{slug:'grind',category:'handball',productId:2,lineTotalMinor:50000}];
const shipping=async(n:number)=>({governorate:'Cairo',shippingMinor:n>=150000?0:5000,rateId:1,revision:1});
describe('Promotion pricing',()=>{
 let old:string|undefined;
 beforeEach(()=>{old=process.env.COMMERCE_PROMOTIONS_ENABLED;process.env.COMMERCE_PROMOTIONS_ENABLED='true';});
 afterEach(()=>{if(old===undefined)delete process.env.COMMERCE_PROMOTIONS_ENABLED;else process.env.COMMERCE_PROMOTIONS_ENABLED=old;});
 it('applies scoped discounts using eligible tax-inclusive merchandise only, capped and rounded',()=>{
  expect(discountFor({...p,scope:'category',category:'football'},lines,150000)).toBe(10000);
  expect(discountFor({...p,scope:'sku',sku_ids:[2],max_discount_minor:2000},lines,150000)).toBe(2000);
  expect(discountFor({...p,scope:'listing',listing_slug:'derby',kind:'fixed',value:200000},lines,150000)).toBe(100000);
  expect(discountFor({...p,min_subtotal_minor:150001},lines,150000)).toBeNull();
  expect(discountFor({...p,kind:'fixed',value:200000},lines,150000)).toBe(149999);
 });
 it('uses the best final total, respecting shipping thresholds and discarding offers that worsen the price',async()=>{
  const query=jest.fn().mockResolvedValue([{...p,code:null,value:100},{...p,id:2,code:null,value:2000}]);
  const result=await resolvePromotion({query} as any,undefined,lines,150000,undefined,shipping);
  expect(result.applied).toMatchObject({key:'2:1',discountMinor:30000,shipping:{shippingMinor:5000}});
  expect(query.mock.calls[0][0]).toContain('p.max_uses');
 });
 it('free shipping is a separate waiver, not merchandise discount',async()=>{
  const query=jest.fn().mockResolvedValue([{...p,kind:'free_shipping',value:0}]);
  const result=await resolvePromotion({query} as any,'LAUNCH',lines,150000,undefined,async()=>({governorate:'Cairo',shippingMinor:5000}));
  expect(result.applied).toMatchObject({discountMinor:0,shippingDiscountMinor:5000});
  expect(result.shipping.shippingMinor).toBe(0);
  await recordPromotion({query} as any,12,result.applied);
  expect(query.mock.calls[1][1]).toEqual([12,1,1,'LAUNCH','Launch',null,0,5000]);
 });
 it('checks phone only on order commit and rejects exhausted code',async()=>{
  const query=jest.fn().mockResolvedValueOnce([{...p,per_phone:1}]).mockResolvedValueOnce([{used:1}]);
  await expect(resolvePromotion({query} as any,'LAUNCH',lines,150000,'+201012345678',shipping)).rejects.toThrow('Promotion unavailable');
  expect(query.mock.calls[1][1]).toEqual([1,'+201012345678']);
 });
 it('rejects unknown manual code, permits no automatic offer and gates disabled feature',async()=>{
  const query=jest.fn().mockResolvedValue([]);
  await expect(resolvePromotion({query} as any,'BAD',lines,150000,undefined,shipping)).rejects.toThrow();
  expect((await resolvePromotion({query} as any,undefined,lines,150000,undefined,shipping)).applied).toBeNull();
  process.env.COMMERCE_PROMOTIONS_ENABLED='false';
  await expect(resolvePromotion({query} as any,'LAUNCH',lines,150000,undefined,shipping)).rejects.toThrow();
 });
 it('validates admin terms and never accepts automatic per-phone limits',()=>{
  const valid={name:'Launch',code:'launch',kind:'percent',value:1000,minSubtotalMinor:0,maxDiscountMinor:null,scope:'all',startsAt:'2026-12-24T00:00:00.000Z',endsAt:'2027-01-01T00:00:00.000Z',maxUses:20,perPhone:1,enabled:false,revision:0};
  expect(promotionInput(valid)).toMatchObject({code:'LAUNCH',value:1000,uses:20,phone:1});
  for(const invalid of [{value:10001},{code:null},{endsAt:valid.startsAt},{scope:'sku',skuIds:[]},{maxUses:0}])expect(()=>promotionInput({...valid,...invalid})).toThrow();
 });
});
