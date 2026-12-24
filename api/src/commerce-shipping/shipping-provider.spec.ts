import {ExternalManualAdapter,InternalDeliveryAdapter,shippingCode,shippingDate,shippingInteger} from './shipping-provider';
import {ShippingOperationsService} from './shipping-operations.service';
import {DataSource} from 'typeorm';

const bookingId='abcdefgh-0000-4000-8000-000000000000';
describe('shipping provider boundary',()=>{
 it('generates stable internal tracking independent of external providers',()=>{
  expect(new InternalDeliveryAdapter().prepare(42,bookingId,{})).toEqual({trackingNumber:'KORA-D-42-ABCDEFGH',bookingReference:null});
  expect(()=>new InternalDeliveryAdapter().prepare(42,bookingId,{trackingNumber:'external'})).toThrow('generates');
 });
 it('requires explicit verification and external references, never synthesizes carrier tracking',()=>{
  const carrier=new ExternalManualAdapter();
  expect(()=>carrier.prepare(42,bookingId,{trackingNumber:'T1',bookingReference:'B1'})).toThrow('Confirm');
  expect(()=>carrier.prepare(42,bookingId,{verified:true,trackingNumber:'T1'})).toThrow('booking reference');
  expect(carrier.prepare(42,bookingId,{verified:true,trackingNumber:' T1 ',bookingReference:' B1 '})).toEqual({trackingNumber:'T1',bookingReference:'B1'});
 });
 it('validates provider code, calendar bounds and exact money',()=>{
  const now=new Date('2026-12-24T11:00:00Z');
  expect(shippingCode('bosta')).toBe('bosta');
  expect(()=>shippingCode('invalid provider')).toThrow();
  expect(shippingDate('2026-12-26',now)).toBe('2026-12-26');
  expect(()=>shippingDate('2027-02-30',now)).toThrow();
  expect(()=>shippingDate('2026-12-23',now)).toThrow();
  expect(()=>shippingDate('2027-12-24',now)).toThrow();
  expect(()=>shippingInteger(0.5,'cost')).toThrow();
  expect(shippingInteger(0,'cost')).toBe(0);
 });
});
describe('shipping booking safeguards',()=>{
 function fixture(state='confirmed',ship='packed',existing?:object,active=true){
  const query=jest.fn(async(sql:string)=>{
   if(sql.includes('SELECT id,state FROM commerce_orders'))return [{id:1,state}];
   if(sql.includes('SELECT status FROM commerce_shipments'))return [{status:ship}];
   if(sql.includes('FROM commerce_shipping_providers WHERE'))return [{mode:'internal',active,name:'KORA Delivery'}];
   if(sql.includes('SELECT *,estimated_delivery'))return existing?[existing]:[];
   return [];
  });
  const db={transaction:jest.fn(async(_isolation,run)=>run({query}))} as unknown as DataSource;
  return {service:new ShippingOperationsService(db),query};
 }
 it('does not book before packing or for an inactive provider',async()=>{
  for(const f of [fixture('awaiting_payment'),fixture('confirmed','dispatched'),fixture('confirmed','packed',undefined,false)]){
   await expect(f.service.book(1,{providerCode:'kora-direct'},5)).rejects.toThrow();
   expect(f.query.mock.calls.some(c=>c[0].includes('INSERT INTO commerce_shipping_bookings'))).toBe(false);
  }
 });
 it('records an internal booking without issuing inventory, requesting pickup or contacting a carrier',async()=>{
  const {service,query}=fixture();
  const spy=jest.spyOn(global,'fetch');
  await service.book(1,{providerCode:'kora-direct'},5);
  expect(query.mock.calls.some(c=>c[0].includes('INSERT INTO commerce_shipping_bookings'))).toBe(true);
  expect(query.mock.calls.some(c=>c[0].includes('warehouse_stock')||c[0].includes('commerce_stock_reservations'))).toBe(false);
  expect(spy).not.toHaveBeenCalled();spy.mockRestore();
 });
 it('returns an existing equivalent booking without creating a duplicate and rejects provider changes',async()=>{
  const {service,query}=fixture('confirmed','packed',{provider_code:'kora-direct',mode:'internal',estimated_delivery:null});
  await service.book(1,{providerCode:'kora-direct'},5);
  await expect(service.book(1,{providerCode:'other'},5)).rejects.toThrow('already exists');
  expect(query.mock.calls.some(c=>c[0].includes('INSERT INTO commerce_shipping_bookings'))).toBe(false);
 });
});
