import {CartRecoveryService,markCartReminderOrder,reminderEmail,reminderInput} from './cart-recovery';
import {DataSource,EntityManager} from 'typeorm';
import {createHash} from 'node:crypto';
const item={slug:'derby',productId:7,quantity:2},token='a'.repeat(43);
const valid={email:'  TEST@example.org ',locale:'en',items:[item],consent:true,turnstileToken:'challenge'};
describe('cart recovery',()=>{
 const old={...process.env};
 beforeEach(()=>{Object.assign(process.env,{NODE_ENV:'test',COMMERCE_CART_RECOVERY_ENABLED:'true',COMMERCE_CART_RECOVERY_SECRET:'s'.repeat(32),COMMERCE_ORDER_EMAIL_ENABLED:'true',COMMERCE_ORDER_EMAIL_LINK_TRACKING_DISABLED:'true',COMMERCE_BREVO_API_KEY:'fake',COMMERCE_ORDER_EMAIL_SENDER:'shop@example.org',COMMERCE_ORDER_EMAIL_ORIGIN:'https://staging.example.org',COMMERCE_CHECKOUT_ENABLED:'true',COMMERCE_STOREFRONT_ENABLED:'true'});});
 afterEach(()=>{process.env={...old};jest.restoreAllMocks();});
 it('requires explicit consent and rejects oversized and duplicate cart items',()=>{
  expect(reminderInput(valid)).toMatchObject({email:'test@example.org',items:[item]});
  expect(()=>reminderInput({...valid,consent:false})).toThrow();
  expect(()=>reminderInput({...valid,items:[item,item]})).toThrow();
  expect(()=>reminderInput({...valid,items:[{...item,quantity:21}]})).toThrow();
 });
 it('renders private bilingual links with no email or prices in URLs',()=>{
  const ar=reminderEmail('test@example.org','ar','https://staging.example.org',token,'shop@example.org');
  expect(ar.htmlContent).toContain('dir="rtl"');
  expect(ar.textContent).toContain('#ar.restore.'+token);
  expect(ar.textContent).toContain('#ar.stop.'+token);
  expect(ar.htmlContent).not.toContain('test@example.org');
 });
 it('requires verification and live cart stock, then stores only the management hash',async()=>{
  const query=jest.fn().mockResolvedValue([]), m={query};
  const db={transaction:jest.fn(async(_isolation,run)=>run(m))} as unknown as DataSource;
  const verify=jest.fn().mockResolvedValue(undefined);
  const service=new CartRecoveryService(db,{publishedProjectionInTransaction:jest.fn().mockResolvedValue({variants:[{productId:7}]})} as any,{onlineStockQuantities:jest.fn().mockResolvedValue(new Map([[7,2]]))} as any,{verify} as any);
  const r=await service.save(valid);
  expect(verify).toHaveBeenCalledWith('challenge');
  expect(r.manageToken).toMatch(/^[\w-]{43}$/);
  const insert=query.mock.calls.find(c=>c[0].includes('INSERT INTO commerce_cart_reminders'));
  expect(insert?.[1][5]).toBe(createHash('sha256').update(r.manageToken).digest('hex'));
  expect(JSON.stringify(query.mock.calls)).not.toContain(r.manageToken);
  query.mockClear();query.mockImplementation(async(sql:string)=>sql.includes('UNION ALL')?[{blocked:true}]:[]);
  expect((await service.save(valid)).accepted).toBe(true);
  expect(query.mock.calls.some(c=>c[0].includes('INSERT INTO commerce_cart_reminders'))).toBe(false);
 });
 it('marks completed orders using hashes, never exposing the credential or email in SQL arguments',async()=>{
  const query=jest.fn().mockResolvedValue([]);
  await markCartReminderOrder({query} as unknown as EntityManager,4,token,'test@example.org');
  expect(query.mock.calls[0][1][0]).toBe(4);
  expect(query.mock.calls[0][1][1]).toBe(createHash('sha256').update(token).digest('hex'));
  expect(JSON.stringify(query.mock.calls)).not.toContain('test@example.org');
  expect(query.mock.calls[0][0]).toContain("email=NULL,items=NULL");
 });
 it('does not send if the customer completed an order or stopped the reminder before the final check',async()=>{
  const query=jest.fn().mockImplementation(async(sql:string)=>sql.includes('WITH candidate')?[{id:'one',email:'test@example.org',items:[item],locale:'en',attempts:1}]:[]);
  const db={query,transaction:jest.fn(async(_isolation,run)=>run({}))} as unknown as DataSource;
  const fetchSpy=jest.spyOn(global,'fetch');
  const service=new CartRecoveryService(db,{publishedProjectionInTransaction:jest.fn().mockResolvedValue({variants:[{productId:7}]})} as any,{onlineStockQuantities:jest.fn().mockResolvedValue(new Map([[7,2]]))} as any,{} as any);
  await service.tick();
  expect(fetchSpy).not.toHaveBeenCalled();
  expect(query.mock.calls.some(c=>c[0].includes('cart_changed_or_completed'))).toBe(true);
 });
});
