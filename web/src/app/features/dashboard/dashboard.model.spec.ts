import { describe, expect, it } from 'vitest';
import { monthSeries } from './dashboard.model';

describe('dashboard monthly sales trend', () => {
  it('fills missing months across year boundaries without inventing sales', () => {
    const rows = monthSeries('2027-02', [{ month: '2026-12', balls: 15, units: 18 }]);
    expect(rows.map(r => r.month)).toEqual(['2026-09','2026-10','2026-11','2026-12','2027-01','2027-02']);
    expect(rows.map(r => r.balls)).toEqual([0,0,0,15,0,0]);
    expect(rows[3].units).toBe(18);
  });
  it('ignores data outside the selected six months', () => {
    expect(monthSeries('2026-12', [{month:'2027-01',balls:1,units:1}]).every(r => r.balls === 0)).toBe(true);
  });
});
