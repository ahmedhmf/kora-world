import { createHash } from 'node:crypto';
import { CommerceOrdersService } from '../commerce-orders/commerce-orders.service';
import { GuestCheckoutService } from './guest-checkout.service';

describe('guest Paymob sandbox', () => {
  const env = process.env;
  const token = 'a'.repeat(43);
  const query = jest.fn();
  const orders = {guestPaymobAvailable: jest.fn(), startGuestCheckout: jest.fn()};
  const guest = new GuestCheckoutService({query} as any,orders as any,{} as any,{} as any,{} as any);
  beforeEach(() => {
    jest.resetAllMocks();
    process.env = {...env,NODE_ENV:'test',COMMERCE_STOREFRONT_ENABLED:'true',COMMERCE_CHECKOUT_ENABLED:'true',
      COMMERCE_PAYMOB_TEST_ENABLED:'true',COMMERCE_GUEST_PAYMOB_TEST_ENABLED:'true',PAYMOB_SECRET_KEY:'egy_sk_test_fixture',
      PAYMOB_PUBLIC_KEY:'egy_pk_test_fixture',PAYMOB_HMAC_SECRET:'fixture',PAYMOB_INTEGRATION_ID:'123',
      PAYMOB_NOTIFICATION_URL:'https://api.test.invalid/commerce-payment-webhooks/paymob',
      PAYMOB_REDIRECTION_URL:'https://shop.test.invalid/payment-return.php',COMMERCE_CHECKOUT_TURNSTILE_HOSTS:'shop.test.invalid'};
  });
  afterEach(()=>{process.env=env;});
  it('requires explicit guest opt-in, test credentials, isolated callback and allowed return host',()=>{
    const service=new CommerceOrdersService({} as any,{} as any);
    expect(service.guestPaymobAvailable()).toBe(true);
    for(const override of [{NODE_ENV:'production'},{COMMERCE_GUEST_PAYMOB_TEST_ENABLED:'false'},
      {PAYMOB_PUBLIC_KEY:'pk_live_fixture'},{PAYMOB_NOTIFICATION_URL:'https://world.korafc.com/api/commerce-payment-webhooks/paymob'},
      {PAYMOB_REDIRECTION_URL:'https://evil.invalid/payment-return.php'},{PAYMOB_REDIRECTION_URL:'https://shop.test.invalid/order'}]){
      const current=process.env;process.env={...current,...override};
      // Provider captures the env object on construction.
      expect(new CommerceOrdersService({} as any,{} as any).guestPaymobAvailable()).toBe(false);
      process.env=current;
    }
  });
  it('advertises COD only unless the sandbox is available',async()=>{
    query.mockResolvedValue([{governorate:'Cairo'}]);orders.guestPaymobAvailable.mockReturnValue(false);
    expect(await guest.governorates()).toMatchObject({paymentMethods:['cod'],governorates:['Cairo'],regions:[{value:'Cairo',nameEn:'Cairo',nameAr:'القاهرة'}]});
    orders.guestPaymobAvailable.mockReturnValue(true);
    expect(await guest.governorates()).toMatchObject({paymentMethods:['cod','prepaid']});
  });
  it('uses only a valid scoped token and a live tracking row',async()=>{
    orders.guestPaymobAvailable.mockReturnValue(true);
    await expect(guest.payment('bad')).rejects.toThrow();
    expect(query).not.toHaveBeenCalled();
    query.mockResolvedValueOnce([]);
    await expect(guest.payment('Bearer '+token)).rejects.toThrow('Checkout not found');
    expect(orders.startGuestCheckout).not.toHaveBeenCalled();
    query.mockResolvedValueOnce([{order_id:12}]);orders.startGuestCheckout.mockResolvedValue({checkoutUrl:'fixture'});
    expect(await guest.payment('Bearer '+token)).toEqual({checkoutUrl:'fixture'});
    expect(query).toHaveBeenLastCalledWith(expect.stringContaining('tracking_expires_at>clock_timestamp()'),[createHash('sha256').update(token).digest('hex')]);
    expect(orders.startGuestCheckout).toHaveBeenCalledWith(12);
  });
  it('rejects disabled guest payments before DB lookup',async()=>{
    orders.guestPaymobAvailable.mockReturnValue(false);
    await expect(guest.payment('Bearer '+token)).rejects.toThrow('Online payment is unavailable');
    expect(query).not.toHaveBeenCalled();
  });
});
