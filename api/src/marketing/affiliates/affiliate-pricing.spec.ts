import { EntityManager } from 'typeorm';
import { normalizeAffiliateCode,rateAmount,resolveAffiliate,recordAffiliate } from './affiliate-pricing';

describe('Affiliate prices are server authoritative',()=>{
  it('normalizes codes and rejects injection and unsupported syntax',()=>{
    expect(normalizeAffiliateCode(' derby-10 ')).toBe('DERBY-10');
    expect(normalizeAffiliateCode(undefined)).toBeUndefined();
    expect(()=>normalizeAffiliateCode("x' OR 1=1")).toThrow();
  });
  it('rounds integer basis points to nearest minor unit',()=>{
    expect(rateAmount(105,1000)).toBe(11);
    expect(rateAmount(319900,1000)).toBe(31990);
  });
  it('snapshots commission on net merchandise and locks eligibility at checkout',async()=>{
    const query=jest.fn().mockResolvedValueOnce([{id:1,participant_id:2,campaign_id:3,influencer_id:4}]).mockResolvedValueOnce([]).mockResolvedValueOnce([]).mockResolvedValueOnce([]).mockResolvedValueOnce([]).mockResolvedValueOnce([{id:1,code:'DERBY',discount_bps:1000,commission_bps:500}]);
    const m={query} as unknown as EntityManager;
    const a=await resolveAffiliate(m,'DERBY',100000,true);
    expect(a).toMatchObject({discountMinor:10000,commissionMinor:4500});
    expect(query.mock.calls[1]).toEqual([expect.stringContaining('marketing_campaigns WHERE id=$1 FOR SHARE'),[3]]);
    expect(query.mock.calls[4]).toEqual([expect.stringContaining('marketing_affiliate_codes WHERE id=$1 FOR SHARE'),[1]]);
    await recordAffiliate(m,12,a);
    expect(query).toHaveBeenLastCalledWith(expect.stringContaining('INSERT INTO marketing_affiliate_orders'),[12,1,'DERBY',1000,500,10000,4500]);
  });
  it('declines unavailable codes and performs no lookup for ordinary checkout',async()=>{
    const query=jest.fn().mockResolvedValue([]);
    const m={query} as unknown as EntityManager;
    expect(await resolveAffiliate(m,undefined,10000)).toBeNull();
    expect(query).not.toHaveBeenCalled();
    await expect(resolveAffiliate(m,'INVALID',10000)).rejects.toThrow('unavailable');
  });
});
