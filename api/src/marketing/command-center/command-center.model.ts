export interface Activity {
  newCreators:number; reviewedCreators:number; sentMessages:number;
  earnedOrders:number; revenueMinor:number; commissionMinor:number; dispatchedGifts:number; giftMinor:number;
}
export interface Queues {
  needsReview:number; needsVerification:number; draftMessages:number; readyToSend:number;
  followUp:number; draftGifts:number; approvedGifts:number; deliveryReview:number; contentReview:number;
  missingOrderCosts:number; budgetRisk:number; overdueCampaigns:number;
}
export interface ScoutOverview {
  pending:number; runs:number; cents:number; monthlyRunLimit:number; monthlyBudgetCents:number;
  enabled:boolean; ready:boolean; scheduleEnabled:boolean; provider:string; canRunWithinLimits:boolean;
  latestStatus:string|null; latestStartedAt:string|null;
}
export type Destination = 'qualification'|'influencers'|'campaigns'|'affiliates'|'scout';
export interface Recommendation {
  key:string; title:string; detail:string; count:number; destination:Destination; priority:'high'|'normal';
}
export const emptyActivity=():Activity=>({newCreators:0,reviewedCreators:0,sentMessages:0,earnedOrders:0,revenueMinor:0,commissionMinor:0,dispatchedGifts:0,giftMinor:0});
export function safeAmount(value:unknown):number{
  const result=Number(value??0);
  if(!Number.isSafeInteger(result)||result<0)throw new Error('Invalid marketing aggregate');
  return result;
}
export function activityTotals(days:Activity[]):Activity{
  const result=emptyActivity();
  for(const d of days)for(const key of Object.keys(result) as (keyof Activity)[])result[key]=safeAmount(result[key]+safeAmount(d[key]));
  return result;
}

// Deterministic recommendations from current queues; these never trigger writes,
// contact creators, turn on Scout, increase budgets or place/dispatch orders.
export function recommendations(q:Queues,scout:ScoutOverview|null,current:Activity):Recommendation[]{
  const results:Recommendation[]=[];
  const add=(key:string,count:number,title:string,detail:string,destination:Destination,priority:Recommendation['priority']='normal')=>{
    if(count>0)results.push({key,count,title,detail,destination,priority});
  };
  add('budgetRisk',q.budgetRisk,'Check near-limit campaign budgets','At least 80% of a positive gift budget is committed. Review remaining commitments before approving additional gifts.','campaigns','high');
  add('overdueCampaigns',q.overdueCampaigns,'Review campaigns past their end date','Resolve open gifts and participants, then close eligible campaigns.','campaigns','high');
  add('missingOrderCosts',q.missingOrderCosts,'Complete direct order costs','Earned affiliate sales lack cost data. Enter estimates before evaluating contribution or increasing spend.','affiliates','high');
  add('deliveryReview',q.deliveryReview,'Check older dispatched gifts','These gifts have been dispatched for at least 7 days and are not marked delivered. Verify receipt or tracking first.','campaigns','high');
  add('contentReview',q.contentReview,'Review outstanding creator content','A gift was delivered at least 7 days ago, but an active accepted participant has no recorded content URL. Check the agreed deliverable.','campaigns');
  add('readyToSend',q.readyToSend,'Review approved outreach before sending','Send approved messages manually when appropriate; record only messages actually sent.','qualification');
  add('followUp',q.followUp,'Review possible follow-ups','The last recorded send was at least 7 days ago; these creators remain contacted or negotiating with no open draft. Check replies externally first.','qualification');
  add('approvedGifts',q.approvedGifts,'Review approved gifts for dispatch','Confirm physical availability and recipient details before any actual warehouse issue.','campaigns');
  add('draftGifts',q.draftGifts,'Review draft gifts','Check creator acceptance, budget and cost estimates before approval.','campaigns');
  add('draftMessages',q.draftMessages,'Review outreach drafts','Edit or approve existing drafts before preparing more messages.','qualification');
  add('needsReview',q.needsReview,'Qualify existing creators','Review evidence and relevance before committing products or more discovery spend.','qualification');
  add('needsVerification',q.needsVerification,'Verify creator sources','These non-rejected creators have no verified platform source. Verify public profiles first.','influencers');
  if(scout){
    add('scoutPending',scout.pending,'Review existing Scout candidates','Review the existing discovery queue before paying for another search.','scout');
    if(scout.enabled&&scout.ready&&!scout.canRunWithinLimits)add('scoutLimit',1,'Scout monthly limit reached','Keep discovery within its configured run and estimated spending limits; continue manual qualification.','scout','high');
  }
  if(current.earnedOrders>0)add('earned',current.earnedOrders,'Review sales-generating collaborations','Compare attributed revenue, net costs and completed deliverables before renewing collaborations.','affiliates');
  return results.sort((a,b)=>Number(b.priority==='high')-Number(a.priority==='high'));
}
