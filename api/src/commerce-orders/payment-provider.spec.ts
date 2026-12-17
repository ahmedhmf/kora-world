import { PaymobPaymentProvider } from './payment-provider';

describe('Paymob test provider',()=>{
  const env={NODE_ENV:'test',COMMERCE_PAYMOB_TEST_ENABLED:'true',PAYMOB_SECRET_KEY:'egy_sk_test_fixture',PAYMOB_PUBLIC_KEY:'egy_pk_test_fixture',
    PAYMOB_HMAC_SECRET:'fixture',PAYMOB_INTEGRATION_ID:'123',PAYMOB_NOTIFICATION_URL:'https://example.invalid/webhook',PAYMOB_REDIRECTION_URL:'https://example.invalid/return'};
  afterEach(()=>jest.restoreAllMocks());
  it('rejects production, live keys and disabled configuration',()=>{
    for(const override of [{NODE_ENV:'production'},{PAYMOB_SECRET_KEY:'sk_live_fixture'},{COMMERCE_PAYMOB_TEST_ENABLED:'false'}]){
      expect(()=>new PaymobPaymentProvider({...env,...override}).assertReady()).toThrow('disabled');
    }
  });
  it('creates hosted checkout with exact EGP minor units and provider order identifier',async()=>{
    const fetchMock=jest.spyOn(globalThis,'fetch').mockResolvedValue(new Response(JSON.stringify({intention_order_id:42,client_secret:'fixture-client'}),{status:201}));
    const result=await new PaymobPaymentProvider(env).createCheckout({orderId:10,amountMinor:319900,expiresIn:600,customerName:'Test Customer',
      customerEmail:'test@example.invalid',customerPhone:'+201000000000',address:'Fixture street',city:'Cairo',governorate:'Cairo'});
    expect(result.providerOrderId).toBe('42');
    const url=new URL(result.checkoutUrl);expect(url.origin).toBe('https://accept.paymob.com');expect(url.searchParams.get('clientSecret')).toBe('fixture-client');
    const [target,options]=fetchMock.mock.calls[0];
    expect(target).toBe('https://accept.paymob.com/v1/intention/');
    expect(JSON.parse(String(options?.body))).toMatchObject({amount:319900,currency:'EGP',payment_methods:[123],expiration:600,special_reference:'KORA-WORLD-10'});
  });
});
