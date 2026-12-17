import { TurnstileVerifier } from './turnstile-verifier';
describe('Guest checkout Turnstile verification',()=>{
  let original:NodeJS.ProcessEnv;
  beforeEach(()=>{original={...process.env};process.env.COMMERCE_CHECKOUT_TURNSTILE_SECRET='fixture';process.env.COMMERCE_CHECKOUT_TURNSTILE_HOSTS='korafc.com';});
  afterEach(()=>{process.env=original;jest.restoreAllMocks();});
  it('validates server-side and requires hostname and action',async()=>{
    const mock=jest.spyOn(globalThis,'fetch').mockResolvedValue(new Response(JSON.stringify({success:true,hostname:'korafc.com',action:'kora_checkout'}),{status:200}));
    await new TurnstileVerifier().verify('token');
    expect(mock.mock.calls[0][0]).toBe('https://challenges.cloudflare.com/turnstile/v0/siteverify');
    expect(JSON.parse(String(mock.mock.calls[0][1]?.body))).toEqual({secret:'fixture',response:'token'});
  });
  it.each([{success:false},{success:true,hostname:'wrong.invalid',action:'kora_checkout'},{success:true,hostname:'korafc.com',action:'login'}])('rejects invalid proof %p',async(body)=>{
    jest.spyOn(globalThis,'fetch').mockResolvedValue(new Response(JSON.stringify(body),{status:200}));
    await expect(new TurnstileVerifier().verify('token')).rejects.toThrow('verification failed');
  });
  it('fails closed without configuration and on transport errors',async()=>{
    delete process.env.COMMERCE_CHECKOUT_TURNSTILE_SECRET;
    await expect(new TurnstileVerifier().verify('token')).rejects.toThrow('not configured');
    process.env.COMMERCE_CHECKOUT_TURNSTILE_SECRET='fixture';
    jest.spyOn(globalThis,'fetch').mockRejectedValue(new Error('network'));
    await expect(new TurnstileVerifier().verify('token')).rejects.toThrow('verification unavailable');
  });
});
