import {describe,expect,it} from 'vitest';
import {changeLabel,displayDay,percentage} from './command-center.model';

describe('Command Center presentation',()=>{
  it('does not compute a percentage from a zero denominator',()=>{
    expect(changeLabel(0,0)).toBe('No activity in either week');
    expect(changeLabel(20,0)).toBe('New activity vs previous week');
  });
  it('represents increases, decreases and no change correctly',()=>{
    expect(changeLabel(15,10)).toBe('+50% vs previous week');
    expect(changeLabel(0,10)).toBe('−100% vs previous week');
    expect(changeLabel(10,10)).toBe('Unchanged vs previous week');
    expect(changeLabel(999,1000)).toBe('−<1% vs previous week');
  });
  it('bounds progress at 100 and treats zero totals as zero progress',()=>{
    expect(percentage(90,100)).toBe(90);
    expect(percentage(120,100)).toBe(100);
    expect(percentage(1,0)).toBe(0);
  });
  it('uses the calendar date independently of browser timezone',()=>{
    expect(displayDay('2026-12-23')).toBe('23 Dec');
  });
});
