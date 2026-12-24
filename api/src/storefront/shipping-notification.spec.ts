import {createHash} from 'node:crypto';
import {queueShippingEmail,shippingEmail,ShippingNotification,shippingEvents} from './shipping-notification';
const fixture={order_id:12,event:'out_for_delivery' as const,locale:'ar' as const,customer_email:'guest@example.invalid',courier:'<script>Courier</script>',tracking_number:'abc',attempts:1,tracking_expires_at:new Date(Date.now()+86400000)};
const configured={NODE_ENV:'test',COMMERCE_ORDER_EMAIL_ENABLED:'true',COMMERCE_SHIPPING_EMAIL_ENABLED:'true',COMMERCE_ORDER_EMAIL_LINK_TRACKING_DISABLED:'true',COMMERCE_BREVO_API_KEY:'fake',COMMERCE_ORDER_EMAIL_SENDER:'shop@example.invalid',COMMERCE_ORDER_EMAIL_ORIGIN:'https://staging.example.invalid'};
describe('shipping notification',()=>{
  let original:NodeJS.ProcessEnv;
  beforeEach(()=>{original=process.env;process.env={...original,...configured};});
  afterEach(()=>{process.env=original;jest.restoreAllMocks();});
  it('only queues eligible transition events, with idempotent insert and opt-in',async()=>{
    const query=jest.fn().mockResolvedValue([]);
    await queueShippingEmail({query} as any,12,'pack');
    await queueShippingEmail({query} as any,12,'out-for-delivery');
    await queueShippingEmail({query} as any,12,'refund-cancel');
    await queueShippingEmail({query} as any,12,'confirm');
    expect(query.mock.calls.map(c=>c[1])).toEqual([[12,'packed'],[12,'out_for_delivery'],[12,'cancelled']]);
    expect(query.mock.calls[0][0]).toContain('ON CONFLICT(order_id,event) DO NOTHING');
    process.env.COMMERCE_SHIPPING_EMAIL_ENABLED='false';
    await queueShippingEmail({query} as any,12,'deliver');
    expect(query).toHaveBeenCalledTimes(3);
  });
  it('renders every event in both languages and escapes courier text',()=>{
    for(const event of shippingEvents){
      const ar=shippingEmail({...fixture,event},'https://staging.example.invalid/track-order.html#ar.test','shop@example.invalid');
      const en=shippingEmail({...fixture,event,locale:'en'},'https://staging.example.invalid/track-order.html#en.test','shop@example.invalid');
      expect(ar.subject).not.toEqual(en.subject);
      expect(ar.htmlContent).toContain('dir="rtl"');
      expect(ar.htmlContent).not.toContain('<script>');
      expect(en.htmlContent).toContain('dir="ltr"');
    }
    const ar=shippingEmail(fixture,'https://staging.example.invalid/track-order.html#ar.test','shop@example.invalid');
    expect(ar.htmlContent).toContain('&lt;script&gt;Courier&lt;/script&gt;');
  });
  const worker=()=>{const query=jest.fn().mockResolvedValueOnce([]).mockResolvedValueOnce([]).mockResolvedValueOnce([fixture]).mockResolvedValueOnce([]);
    return {query,service:new ShippingNotification({query} as any)};};
  it('claims current event only, hashes a new independent link and records provider acceptance',async()=>{
    const {query,service}=worker();
    const fetchMock=jest.spyOn(globalThis,'fetch').mockResolvedValue(new Response(JSON.stringify({messageId:'fixture'}),{status:201}));
    await service.tick();
    const body=JSON.parse(String(fetchMock.mock.calls[0][1]?.body)),token=body.textContent.match(/#ar\.([A-Za-z0-9_-]{43})/)[1];
    expect(query.mock.calls[2][1]).toEqual([createHash('sha256').update(token).digest('hex')]);
    expect(query.mock.calls[1][0]).toContain('superseded_or_expired');
    expect(query.mock.calls[2][0]).toContain('FOR UPDATE OF e SKIP LOCKED');
    expect(JSON.stringify(query.mock.calls)).not.toContain(token);
    expect(query.mock.calls[3][1]).toEqual([12,'out_for_delivery','sent','','fixture']);
  });
  it('does not resend uncertain provider outcomes, retries only explicit rate limits',async()=>{
    const mock=jest.spyOn(globalThis,'fetch').mockRejectedValueOnce(Error('timeout')).mockResolvedValueOnce(new Response('{}',{status:429}));
    const a=worker();await a.service.tick();expect(a.query.mock.calls[3][1]).toEqual([12,'out_for_delivery','review','uncertain',null]);
    const b=worker();await b.service.tick();expect(b.query.mock.calls[3][1]).toEqual([12,'out_for_delivery','queued','rate_limited',null]);
    expect(mock).toHaveBeenCalledTimes(2);
  });
  it('does not contact Brevo when shipping is disabled',async()=>{
    process.env.COMMERCE_SHIPPING_EMAIL_ENABLED='false';
    const {query,service}=worker();const mock=jest.spyOn(globalThis,'fetch');
    await service.tick();expect(query).not.toHaveBeenCalled();expect(mock).not.toHaveBeenCalled();
  });
});
