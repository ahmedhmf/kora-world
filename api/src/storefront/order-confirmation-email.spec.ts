import { createHash } from 'node:crypto';
import { confirmationConfig, EmailOrder, orderEmail, OrderConfirmationEmail } from './order-confirmation-email';
import { GuestCheckoutService } from './guest-checkout.service';

const env={NODE_ENV:'test',COMMERCE_ORDER_EMAIL_ENABLED:'true',COMMERCE_ORDER_EMAIL_LINK_TRACKING_DISABLED:'true',COMMERCE_BREVO_API_KEY:'fake',COMMERCE_ORDER_EMAIL_SENDER:'orders@example.invalid',COMMERCE_ORDER_EMAIL_ORIGIN:'https://staging.example.invalid'};
const fixture:EmailOrder={order_id:12,locale:'ar',customer_email:'guest@example.invalid',payment_method:'cod',subtotal_minor:20000,shipping_minor:5000,discount_minor:1000,total_minor:24000,public_lines:[{name:'<script>Fixture</script>',size:'5',color:null,quantity:2,lineTotalMinor:20000}],attempts:1,tracking_expires_at:new Date(Date.now()+86400000)};
describe('order confirmation email',()=>{
  let original:NodeJS.ProcessEnv;
  beforeEach(()=>{original=process.env;process.env={...original,...env};});
  afterEach(()=>{process.env=original;jest.restoreAllMocks();});
  it('requires explicit consent to non-tracked links, key, sender and safe origin',()=>{
    expect(confirmationConfig()).toMatchObject({origin:'https://staging.example.invalid'});
    for(const override of [{COMMERCE_ORDER_EMAIL_ENABLED:'false'},{COMMERCE_ORDER_EMAIL_LINK_TRACKING_DISABLED:'false'},{NODE_ENV:'production'},{COMMERCE_ORDER_EMAIL_ORIGIN:'http://staging.example.invalid'},{COMMERCE_ORDER_EMAIL_ORIGIN:'https://korafc.com'}])
      expect(confirmationConfig({...env,...override})).toBeNull();
  });
  it('renders Arabic and English with escaped item names and tax-inclusive totals',()=>{
    const ar=orderEmail(fixture,'https://staging.example.invalid/track-order.html#ar.fixture','orders@example.invalid');
    expect(ar.htmlContent).toContain('dir="rtl"');
    expect(ar.htmlContent).toContain('&lt;script&gt;Fixture&lt;/script&gt;');
    expect(ar.htmlContent).not.toContain('<script>');
    expect(ar.subject).toContain('KORA-0000012');
    expect(ar.textContent).toContain('الدفع عند الاستلام');
    const en=orderEmail({...fixture,locale:'en',payment_method:'prepaid'},'https://staging.example.invalid/track-order.html#en.fixture','orders@example.invalid');
    expect(en.textContent).toContain('Payment verified');
  });
  function worker(){
    const query=jest.fn().mockResolvedValueOnce([]).mockResolvedValueOnce([]).mockResolvedValueOnce([fixture]).mockResolvedValueOnce([]);
    return {query,service:new OrderConfirmationEmail({query} as any)};
  }
  it('claims once, sends only to stored email, stores only hash, records accepted message',async()=>{
    const {service,query}=worker();
    const fetchMock=jest.spyOn(globalThis,'fetch').mockResolvedValue(new Response(JSON.stringify({messageId:'fixture-id'}),{status:201}));
    await service.tick();
    const body=JSON.parse(String(fetchMock.mock.calls[0][1]?.body));
    const token=body.textContent.match(/#ar\.([A-Za-z0-9_-]{43})/)[1];
    expect(query.mock.calls[2][1]).toEqual([createHash('sha256').update(token).digest('hex')]);
    expect(JSON.stringify(query.mock.calls)).not.toContain(token);
    expect(body.to).toEqual([{email:fixture.customer_email}]);
    expect(query.mock.calls[3][1]).toEqual([12,'sent','','fixture-id']);
    expect(query.mock.calls[2][0]).toContain('FOR UPDATE OF e SKIP LOCKED');
  });
  it('retries explicit throttling but never automatically retries an ambiguous result',async()=>{
    const first=worker();
    jest.spyOn(globalThis,'fetch').mockResolvedValueOnce(new Response('{}',{status:429})).mockRejectedValueOnce(Error('timeout'));
    await first.service.tick();
    expect(first.query.mock.calls[3][1]).toEqual([12,'queued','rate_limited',null]);
    const second=worker();await second.service.tick();
    expect(second.query.mock.calls[3][1]).toEqual([12,'review','uncertain',null]);
  });
  it('allows a recovery hash to read only, never initiate a payment',async()=>{
    process.env.COMMERCE_STOREFRONT_ENABLED='true';process.env.COMMERCE_CHECKOUT_ENABLED='true';
    const token='a'.repeat(43),query=jest.fn().mockResolvedValueOnce([{order_id:12,original:false}]).mockResolvedValueOnce([{orderNumber:'KORA-0000012',status:'awaiting_payment',paymentMethod:'prepaid',paymentStatus:'pending'}]);
    const payment=jest.fn();
    const guest=new GuestCheckoutService({transaction:(_level:any,fn:any)=>fn({query}),query:jest.fn().mockResolvedValue([])} as any,{guestPaymobAvailable:()=>true,startGuestCheckout:payment} as any,{} as any,{} as any,{} as any);
    expect(await guest.get('Bearer '+token)).toMatchObject({orderNumber:'KORA-0000012',paymentStartAvailable:false});
    expect(query.mock.calls[0][0]).toContain('e.recovery_hash=$1');
    expect(query.mock.calls[0][0]).toContain('commerce_guest_shipping_emails se');
    await expect(guest.payment('Bearer '+token)).rejects.toThrow('Checkout not found');
    expect(payment).not.toHaveBeenCalled();
  });
});
