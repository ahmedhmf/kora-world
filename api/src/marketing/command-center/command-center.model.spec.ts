import { activityTotals, emptyActivity, Queues, recommendations, safeAmount, ScoutOverview } from './command-center.model';

const empty:Queues={needsReview:0,needsVerification:0,draftMessages:0,readyToSend:0,followUp:0,draftGifts:0,approvedGifts:0,deliveryReview:0,contentReview:0,missingOrderCosts:0,budgetRisk:0,overdueCampaigns:0};
const scout:ScoutOverview={pending:3,runs:10,cents:100,monthlyRunLimit:10,monthlyBudgetCents:500,enabled:true,ready:true,scheduleEnabled:false,provider:'openai',canRunWithinLimits:false,latestStatus:'completed',latestStartedAt:null};

describe('Marketing Command Center weekly metrics and recommendations',()=>{
  it('sums exactly in EGP minor units and does not invent activity for empty periods',()=>{
    expect(activityTotals([])).toEqual(emptyActivity());
    expect(activityTotals([{...emptyActivity(),revenueMinor:10001,earnedOrders:1},{...emptyActivity(),revenueMinor:20002,giftMinor:999}]))
      .toEqual({...emptyActivity(),revenueMinor:30003,earnedOrders:1,giftMinor:999});
    expect(()=>safeAmount(Number.MAX_SAFE_INTEGER+1)).toThrow('Invalid marketing aggregate');
  });
  it('puts budget and cost safeguards before new outreach or product gifts',()=>{
    const result=recommendations({...empty,needsReview:8,readyToSend:2,budgetRisk:1,missingOrderCosts:3},null,emptyActivity());
    expect(result.map(r=>r.key)).toEqual(['budgetRisk','missingOrderCosts','readyToSend','needsReview']);
    expect(result[0].priority).toBe('high');
  });
  it('labels follow-up as a manual review of external replies, not a confirmed nonresponse',()=>{
    expect(recommendations({...empty,followUp:2},null,emptyActivity())[0].detail).toContain('Check replies externally first');
  });
  it('includes Scout recommendations only for a supplied admin overview',()=>{
    expect(recommendations(empty,null,emptyActivity())).toEqual([]);
    const result=recommendations(empty,scout,emptyActivity());
    expect(result.map(r=>r.key)).toEqual(['scoutLimit','scoutPending']);
    expect(recommendations(empty,{...scout,enabled:false,pending:0},emptyActivity())).toEqual([]);
  });
  it('recommends reviewing earned collaborations without claiming profitability',()=>{
    const result=recommendations(empty,null,{...emptyActivity(),earnedOrders:2});
    expect(result[0]).toMatchObject({key:'earned',count:2,destination:'affiliates'});
    expect(result[0].detail).toContain('net costs');
  });
});
