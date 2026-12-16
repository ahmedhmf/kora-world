import { describe,expect,it } from 'vitest';
import { compareCents,currencyCents,progressPercent,targetEditValue } from './dashboard-performance.model';

describe('sales performance money and progress',()=>{
  it('compares cents without mixing currencies or floating point rounding',()=>{
    expect(compareCents('9007199254740993','9007199254740992')).toBe(1);
    expect(currencyCents([{currency:'EGP',cents:'200'},{currency:'USD',cents:'30'}],'USD')).toBe('30');
    expect(currencyCents([{currency:'EGP',cents:'200'}],'EUR')).toBe('0');
  });
  it('rounds progress and retains over-achievement',()=>{
    expect(progressPercent('1','3')).toBe(33);
    expect(progressPercent('150','100')).toBe(150);
  });
  it('edits stored cents without precision loss',()=>{
    expect(targetEditValue({id:1,metric:'revenue',scope:'EGP',label:null,value:'12345',actual:'0',updatedAt:''})).toBe('123.45');
  });
});
