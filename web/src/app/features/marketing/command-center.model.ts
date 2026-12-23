export interface Activity {
  newCreators:number;reviewedCreators:number;sentMessages:number;
  earnedOrders:number;revenueMinor:number;commissionMinor:number;dispatchedGifts:number;giftMinor:number;
}
export interface CommandCenterSnapshot {
  window:{asOf:string;today:string;currentFrom:string;currentTo:string;previousFrom:string;previousTo:string};
  pipeline:{total:number;discovered:number;approved:number;conversations:number;partners:number;rejected:number;reviewed:number;verified:number};
  queues:{needsReview:number;needsVerification:number;draftMessages:number;readyToSend:number;followUp:number;draftGifts:number;approvedGifts:number;deliveryReview:number;contentReview:number;missingOrderCosts:number;budgetRisk:number;overdueCampaigns:number};
  week:{current:Activity;previous:Activity;days:(Activity&{day:string})[]};
  budget:{activeCampaigns:number;draftCampaigns:number;budgetMinor:number;committedMinor:number};
  campaigns:{id:number;name:string;endDate:string|null;budgetMinor:number;committedMinor:number;dispatchedMinor:number}[];
  lifetime:{attributedOrders:number;earnedOrders:number;revenueMinor:number;commissionMinor:number;giftMinor:number;directCostMinor:number;missingOrderCosts:number;unknownRecognitionDates:number;contributionMinor:number|null;roi:number|null};
  creators:{id:number;name:string;earnedOrders:number;revenueMinor:number;commissionMinor:number}[];
  scout:{pending:number;runs:number;cents:number;monthlyRunLimit:number;monthlyBudgetCents:number;enabled:boolean;ready:boolean;scheduleEnabled:boolean;provider:string;canRunWithinLimits:boolean;latestStatus:string|null;latestStartedAt:string|null}|null;
  recommendations:{key:string;title:string;detail:string;count:number;destination:'qualification'|'influencers'|'campaigns'|'affiliates'|'scout';priority:'high'|'normal'}[];
}
export function changeLabel(current:number,previous:number):string{
  if(current===0&&previous===0)return 'No activity in either week';
  if(previous===0)return 'New activity vs previous week';
  const difference=current-previous;
  if(difference===0)return 'Unchanged vs previous week';
  const pct=Math.abs(difference/previous*100);
  if(pct<1)return (difference>0?'+':'−')+'<1% vs previous week';
  return (difference>0?'+':'−')+Math.round(pct).toLocaleString('en-US')+'% vs previous week';
}
export function percentage(value:number,total:number):number{
  return total>0?Math.min(100,Math.max(0,value/total*100)):0;
}
export function displayDay(day:string):string{
  return new Intl.DateTimeFormat('en-GB',{month:'short',day:'numeric',timeZone:'UTC'}).format(new Date(day+'T00:00:00Z'));
}
