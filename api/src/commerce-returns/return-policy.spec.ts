import {refundMerchandise,requestInput,inspectionInput,validateInspection} from './return-policy';
import {assertNoReturnCase,ReturnsService} from './returns.service';
import {returnEmail} from './return-notification';
import {DataSource,EntityManager} from 'typeorm';
import {randomUUID} from 'node:crypto';
describe('return policy',()=>{
 const valid={requestKey:randomUUID(),kind:'return',reason:'damaged',locale:'en',items:[{productId:3,quantity:1}]};
 it('rejects duplicate, invalid quantities and unexpected fields',()=>{
  expect(requestInput(valid).items).toEqual(valid.items);
  expect(()=>requestInput({...valid,items:[...valid.items,...valid.items]})).toThrow('Duplicate');
  expect(()=>requestInput({...valid,items:[{productId:3,quantity:0}]})).toThrow();
  expect(()=>requestInput({...valid,refundMinor:999})).toThrow();
 });
 it('requires all approved units and excludes duplicate inspections',()=>{
  const selected=inspectionInput([{productId:3,saleable:1,damaged:1,discarded:0}]);
  expect(()=>validateInspection(selected,[{product_id:3,quantity:2}])).not.toThrow();
  expect(()=>validateInspection(selected,[{product_id:3,quantity:1}])).toThrow('exactly match');
  expect(()=>inspectionInput([...selected,...selected])).toThrow();
 });
 it('allocates discounted merchandise exactly across multiple cases and rounding',()=>{
  const lines=[{product_id:1,quantity:3,line_total_minor:1002},{product_id:2,quantity:2,line_total_minor:666}],discount=137;
  const previous=new Map<number,number>();let total=0;
  for(const [id,n] of [[1,1],[2,1],[1,2],[2,1]]){total+=refundMerchandise(lines,discount,previous,new Map([[id,n]]));previous.set(id,(previous.get(id)||0)+n);}
  expect(total).toBe(1668-137);
  expect(()=>refundMerchandise(lines,discount,previous,new Map([[1,1]]))).toThrow('exceeds');
 });
 it('handles large EGP minor units without floating point rounding',()=>{
  expect(refundMerchandise([{product_id:1,quantity:2,line_total_minor:2147483646}],2147483645,new Map(),new Map([[1,2]]))).toBe(1);
 });
 it('blocks legacy stock and refund actions whenever a non-rejected case exists',async()=>{
  await expect(assertNoReturnCase({query:jest.fn().mockResolvedValue([{exists:1}])} as unknown as EntityManager,1)).rejects.toThrow('duplicate');
  await expect(assertNoReturnCase({query:jest.fn().mockResolvedValue([])} as unknown as EntityManager,1)).resolves.toBeUndefined();
 });
 it('private emails contain bilingual status but no recipient details in content',()=>{
  const email=returnEmail('ar','approved',42,'client@example.org','shop@example.org','https://example.org/track-order.html#ar.'+'x'.repeat(43));
  expect(email.htmlContent).toContain('dir="rtl"');expect(email.textContent).not.toContain('client@example.org');expect(email.subject).toContain('KORA-0000042');
 });
 it('guest request with insufficient return quantity cannot create a case',async()=>{
  const query=jest.fn().mockImplementation(async(sql:string)=>{
   if(sql.includes('SELECT * FROM commerce_orders'))return [{id:1,state:'fulfilled'}];
   if(sql.includes('SELECT * FROM commerce_shipments'))return [{status:'delivered'}];
   if(sql.includes('SELECT l.product_id'))return [{productId:3,quantity:0}];
   return [];
  });
  const db={transaction:jest.fn(async(_isolation,run)=>run({query}))} as unknown as DataSource;
  await expect(new ReturnsService(db).create(1,valid,1)).rejects.toThrow('exceed');
  expect(query.mock.calls.some(c=>c[0].includes('INSERT INTO commerce_return_cases'))).toBe(false);
 });
});
