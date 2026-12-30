import {bundleDiscount,matchBundle,BundleTerm,BundleLine} from './bundle-pricing';
import {bundleInput} from './bundles.module';
const term:BundleTerm={id:1,revision:1,nameEn:'Set',nameAr:'مجموعة',descriptionEn:'',descriptionAr:'',kind:'fixed_price',value:150,components:[{productId:1,listingId:1,slug:'a',quantity:1},{productId:2,listingId:2,slug:'b',quantity:1}]};
const lines:BundleLine[]=[{productId:1,slug:'a',category:'football',quantity:3,unitPriceMinor:100,lineTotalMinor:300},{productId:2,slug:'b',category:'football',quantity:2,unitPriceMinor:100,lineTotalMinor:200}];
describe('bundle policy',()=>{
 it('matches exact variants, counts complete sets only and leaves extra units undiscounted',()=>{
 expect(matchBundle(term,lines)).toMatchObject({sets:2,retailMinor:400,discountMinor:100});
 expect(matchBundle(term,[lines[0],{...lines[1],productId:3}])).toBeNull();
 expect(matchBundle(term,[lines[0],{...lines[1],slug:'other'}])).toBeNull();
 });
 it('never applies a negative or zero price and suppresses a non-saving fixed price',()=>{
 expect(bundleDiscount('fixed_price',250,200)).toBe(0);
 expect(bundleDiscount('percent',10000,200)).toBe(199);
 expect(bundleDiscount('percent',1250,201)).toBe(25);
 });
 it('rejects duplicate SKUs, single-unit bundles and excessive quantities',()=>{
 const b={...term,enabled:true,revision:0};
 expect(bundleInput(b).components).toHaveLength(2);
 expect(()=>bundleInput({...b,components:[b.components[0]]})).toThrow();
 expect(()=>bundleInput({...b,components:[b.components[0],b.components[0]]})).toThrow();
 expect(()=>bundleInput({...b,components:[{...b.components[0],quantity:21}]})).toThrow();
 });
});
