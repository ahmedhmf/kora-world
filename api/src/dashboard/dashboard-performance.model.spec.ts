import { parseTarget, periodBounds } from './dashboard-performance.model';

describe('dashboard performance periods and targets', () => {
  it('uses calendar-quarter boundaries across year end', () => {
    expect(periodBounds('2026-12','quarter')).toEqual({period:'quarter',start:'2026-10-01',end:'2027-01-01'});
    expect(periodBounds('2026-06','year')).toEqual({period:'year',start:'2026-01-01',end:'2027-01-01'});
    expect(periodBounds('2026-02','month').end).toBe('2026-03-01');
  });
  it('stores revenue as exact integer cents with a currency scope', () => {
    expect(parseTarget({month:'2026-12',period:'month',metric:'revenue',scope:'EGP',value:'1234.05'}).amount).toBe('123405');
    expect(parseTarget({month:'2026-12',period:'month',metric:'revenue',scope:'USD',value:'1.1'}).amount).toBe('110');
  });
  it('rejects invalid period, invalid quantity, and cross-metric scope', () => {
    expect(()=>periodBounds('2026-13','quarter')).toThrow();
    expect(()=>periodBounds('2026-12','week')).toThrow();
    const base={month:'2026-12',period:'month',metric:'balls',scope:'',value:'10'};
    expect(()=>parseTarget({...base,value:'10.5'})).toThrow();
    expect(()=>parseTarget({...base,value:'0'})).toThrow();
    expect(()=>parseTarget({...base,scope:'EGP'})).toThrow();
    expect(()=>parseTarget({...base,metric:'revenue',scope:'EGP',value:'1.234'})).toThrow();
    expect(()=>parseTarget({...base,metric:'product_units',scope:'123 OR 1=1'})).toThrow();
  });
});
