import {describe,expect,it} from 'vitest';
import {affiliateTotals,Row} from './affiliate.model';
const row={participantId:1,creatorName:'Creator',participantStatus:'accepted',id:1,code:'DERBY',discountBps:1000,commissionBps:500,enabled:true,revision:1,orders:2,earnedOrders:1,revenueMinor:'90000',discountMinor:'10000',commissionMinor:'4500',directCostMinor:'45000',missingCosts:0,giftMinor:'10000'} satisfies Row;
describe('Affiliate performance estimates',()=>{
 it('excludes discounts already reflected in net revenue and uses dispatched gifting cost',()=>{
  expect(affiliateTotals([row])).toMatchObject({orders:1,revenue:90000,investment:14500,profit:30500,roi:30500/14500*100});
 });
 it('does not present profit or ROI for incomplete cost data or ROI for zero spend',()=>{
  expect(affiliateTotals([{...row,missingCosts:1}])).toMatchObject({profit:null,roi:null});
  expect(affiliateTotals([])).toMatchObject({profit:0,roi:null});
 });
});
