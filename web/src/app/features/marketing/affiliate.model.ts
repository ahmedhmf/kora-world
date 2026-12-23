export interface Row {participantId:number;creatorName:string;participantStatus:string;id:number|null;code:string|null;discountBps:number|null;commissionBps:number|null;enabled:boolean|null;revision:number|null;orders:number;earnedOrders:number;revenueMinor:string;discountMinor:string;commissionMinor:string;directCostMinor:string;missingCosts:number;giftMinor:string}
export function affiliateTotals(rows:Row[]){
 const sum=(key:'revenueMinor'|'discountMinor'|'commissionMinor'|'directCostMinor'|'giftMinor')=>rows.reduce((n,r)=>n+Number(r[key]),0);
 const revenue=sum('revenueMinor'),commission=sum('commissionMinor'),gifts=sum('giftMinor'),direct=sum('directCostMinor'),missing=rows.reduce((n,r)=>n+r.missingCosts,0),investment=commission+gifts;
 const profit=missing?null:revenue-direct-investment;
 return {revenue,commission,gifts,direct,missing,investment,profit,roi:profit!==null&&investment>0?profit/investment*100:null,orders:rows.reduce((n,r)=>n+r.earnedOrders,0)};
}
