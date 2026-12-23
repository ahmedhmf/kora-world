import {describe,expect,it} from 'vitest';
import {giftPayload,toMinor} from './campaign.model';

describe('campaign monetary forms',()=>{
  it('converts EGP to exact minor units',()=>{
    expect(toMinor(0)).toBe(0);
    expect(toMinor(12.34)).toBe(1234);
    expect(toMinor(0.29)).toBe(29);
  });
  it.each([null,-1,1.001,Infinity,10000001])('rejects invalid costs %s',cost=>expect(()=>toMinor(cost)).toThrow());
  it('requires explicit cost and positive integer quantity',()=>{
    const line={productId:1,productName:'Derby',articleNumber:'A',warehouseId:1,warehouseName:'Cairo',locationId:2,locationCode:'A1',quantity:2,unitCostEGP:100.25};
    const form={participantId:1,shippingEGP:15,notes:' ',lines:[line]};
    expect(giftPayload(form)).toEqual({participantId:1,shippingMinor:1500,notes:null,lines:[{productId:1,warehouseId:1,locationId:2,quantity:2,unitCostMinor:10025}]});
    expect(()=>giftPayload({...form,lines:[{...line,unitCostEGP:null}]})).toThrow();
    expect(()=>giftPayload({...form,lines:[{...line,quantity:1.5}]})).toThrow();
  });
});
