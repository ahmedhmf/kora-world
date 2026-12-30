import { AnalyticsFilters, period, periods } from './analytics-policy';

export interface OrderFact {
  id:number; day:string; state:string; shipment:string|null; payment:string; governorate:string;
  subtotal:number; discount:number; shipping:number; total:number;
  captured:number; refunded:number; legacyRefund:number; settledGross:number|null; settlementFee:number|null;
  actualShipping:number|null; legacyRestocked:boolean|null; expired:boolean;
  promoId:number|null; promoName:string|null; promoCode:string|null; shippingDiscount:number|null;
}
export interface LineFact {orderId:number; productId:number; name:string; article:string; size:string|null; color:string|null; quantity:number; gross:number}
export interface CaseFact {id:string;orderId:number;kind:string;status:string;reason:string;inspectionOrder:string|null;refund:number;shippingRefund:number}
export interface CaseLine {caseId:string;productId:number;quantity:number;saleable:number|null;damaged:number|null;discarded:number|null}
export interface CashFact {day:string;captured:number;refunded:number}
export interface StockFact {productId:number;name:string;article:string;size:string|null;color:string|null;allocated:number;held:number;available:number;listed:boolean}
export interface CostAssumptions {packagingMinor:number|null;shippingMinor:number|null;unitCosts:Map<number,number>}
const stats=()=>({orders:0,capturedOrders:0,fulfilled:0,delivered:0,cancelled:0,expired:0,failed:0,returned:0,bookedMinor:0,discountMinor:0,shippingMinor:0,capturedMinor:0,refundedMinor:0,netMinor:0});
type Stats=ReturnType<typeof stats>;
function addStats(s:Stats,o:OrderFact){
  s.orders++;s.capturedOrders+=Number(o.captured>0);s.fulfilled+=Number(o.state==='fulfilled');
  s.delivered+=Number(o.shipment==='delivered');s.cancelled+=Number(o.state==='cancelled');s.expired+=Number(o.expired);
  s.failed+=Number(o.shipment==='failed');s.returned+=Number(o.shipment==='returned');
  s.bookedMinor+=o.total;s.discountMinor+=o.discount;s.shippingMinor+=o.shipping;
  s.capturedMinor+=o.captured;s.refundedMinor+=o.refunded;s.netMinor+=o.captured-o.refunded;
}
function group<T,K>(rows:T[],key:(r:T)=>K){const m=new Map<K,T[]>();for(const r of rows){const k=key(r),a=m.get(k);if(a)a.push(r);else m.set(k,[r]);}return m;}
function get<K,V>(m:Map<K,V>,k:K,create:()=>V){let v=m.get(k);if(v===undefined){v=create();m.set(k,v);}return v;}
function allocateLineNets(lines:LineFact[],discount:number,subtotal:number){
  const nets=new Map<number,number>();let accumulated=0n;
  for(const l of [...lines].sort((a,b)=>a.productId-b.productId)){
    const before=accumulated;accumulated+=BigInt(l.gross);
    const share=BigInt(discount)*accumulated/BigInt(subtotal)-BigInt(discount)*before/BigInt(subtotal);
    nets.set(l.productId,l.gross-Number(share));
  }return nets;
}
// Match S11's cumulative rounding, including cases inspected before a later refund.
function returnedValue(net:number,qty:number,past:number,n:number){
  return Number(BigInt(net)*BigInt(past+n)/BigInt(qty)-BigInt(net)*BigInt(past)/BigInt(qty));
}
export function buildAnalytics(f:AnalyticsFilters,orders:OrderFact[],lines:LineFact[],cases:CaseFact[],caseLines:CaseLine[],cash:CashFact[],stock:StockFact[],costs:CostAssumptions|null,governorates:string[]){
  const summary=stats(), trend=new Map(periods(f).map(date=>[date,{date,...stats(),cashCapturedMinor:0,cashRefundedMinor:0,cashNetMinor:0}]));
  const regions=new Map<string,Stats>(), productMap=new Map<number,{productId:number;name:string;article:string;size:string|null;color:string|null;orders:number;orderedUnits:number;shippedUnits:number;inspectedUnits:number;saleableUnits:number;damagedUnits:number;discardedUnits:number;netMerchandiseMinor:number;discountMinor:number}>();
  const skuCosts=new Map<number,{eligibleOrders:number;coveredOrders:number;netMerchandiseMinor:number;landedCostMinor:number;estimatedMerchandiseContributionMinor:number}>();
  const promos=new Map<number,{id:number;name:string;code:string|null;shippingDiscountMinor:number;stats:Stats}>();
  const cod={orders:0,uncollectedOrders:0,uncollectedMinor:0,deliveredUncollectedMinor:0,collectedMinor:0,refundedMinor:0,unsettledGrossMinor:0,settledGrossMinor:0,settlementFeesMinor:0,settledNetMinor:0};
  const returns={cases:0,requested:0,approved:0,rejected:0,inspected:0,completed:0,exchanges:0,requestedUnits:0,inspectedUnits:0,saleableUnits:0,damagedUnits:0,discardedUnits:0,legacyReturnedOrders:0,refundedOrders:0,refundMinor:0,shippingRefundMinor:0,reasons:[] as {reason:string;cases:number}[]};
  const reasons=new Map<string,number>(), lineGroups=group(lines,l=>l.orderId), caseGroups=group(cases,c=>c.orderId), returnLines=group(caseLines,l=>l.caseId);
  const profitability={eligibleOrders:0,coveredOrders:0,missingUnitCostOrders:0,missingPackagingOrders:0,missingShippingOrders:0,estimatedShippingOrders:0,coveredNetMinor:0,landedCostMinor:0,packagingCostMinor:0,shippingCostMinor:0,estimatedContributionMinor:0};
  for(const o of orders){
    addStats(summary,o);addStats(trend.get(period(o.day,f.granularity))!,o);addStats(get(regions,o.governorate,stats),o);
    if(o.promoId!==null){const p=get(promos,o.promoId,()=>({id:o.promoId!,name:o.promoName||'Promotion',code:o.promoCode,shippingDiscountMinor:0,stats:stats()}));p.shippingDiscountMinor+=o.shippingDiscount??0;addStats(p.stats,o);}
    if(o.payment==='cod'){
      cod.orders++;cod.collectedMinor+=o.captured;cod.refundedMinor+=o.refunded;
      if(!o.captured&&['confirmed','fulfilled'].includes(o.state)&&!['failed','returned','cancelled'].includes(o.shipment??'')){
        cod.uncollectedOrders++;cod.uncollectedMinor+=o.total;if(o.shipment==='delivered')cod.deliveredUncollectedMinor+=o.total;
      }
      if(o.settledGross===null)cod.unsettledGrossMinor+=o.captured;else{cod.settledGrossMinor+=o.settledGross;cod.settlementFeesMinor+=o.settlementFee??0;cod.settledNetMinor+=o.settledGross-(o.settlementFee??0);}
    }
    const ol=lineGroups.get(o.id)??[], nets=allocateLineNets(ol,o.discount,o.subtotal), orderCases=caseGroups.get(o.id)??[];
    const inspected=new Map<number,number>(),saleable=new Map<number,number>(),damaged=new Map<number,number>(),discarded=new Map<number,number>(),refunded=new Map<number,number>();
    if(o.refunded>0){returns.refundedOrders++;returns.refundMinor+=o.refunded;}
    for(const c of orderCases){
      returns.cases++;if(c.status==='requested')returns.requested++;if(c.status==='approved')returns.approved++;if(c.status==='rejected')returns.rejected++;if(c.status==='inspected')returns.inspected++;if(c.status==='completed')returns.completed++;if(c.kind==='exchange')returns.exchanges++;
      reasons.set(c.reason,(reasons.get(c.reason)??0)+1);returns.requestedUnits+=(returnLines.get(c.id)??[]).reduce((sum,l)=>sum+l.quantity,0);if(c.refund>0)returns.shippingRefundMinor+=c.shippingRefund;
    }
    // Inspection event sequence is a bigint; no lossy conversion of the sequence ID.
    for(const c of orderCases.filter(c=>c.inspectionOrder!==null).sort((a,b)=>BigInt(a.inspectionOrder!)<BigInt(b.inspectionOrder!)?-1:1)){
      for(const l of returnLines.get(c.id)??[]){
        const original=ol.find(x=>x.productId===l.productId);if(!original||l.saleable===null)continue;
        const past=inspected.get(l.productId)??0;
        if(c.refund>0)refunded.set(l.productId,(refunded.get(l.productId)??0)+returnedValue(nets.get(l.productId)!,original.quantity,past,l.quantity));
        inspected.set(l.productId,past+l.quantity);saleable.set(l.productId,(saleable.get(l.productId)??0)+l.saleable);
        damaged.set(l.productId,(damaged.get(l.productId)??0)+(l.damaged??0));discarded.set(l.productId,(discarded.get(l.productId)??0)+(l.discarded??0));
      }
    }
    const legacy=o.shipment==='returned'&&inspected.size===0;
    if(legacy)returns.legacyReturnedOrders++;
    if(o.legacyRefund>0)returns.shippingRefundMinor+=o.shipping;
    let landed=0,missingUnit=false;
    for(const l of ol){
      const net=nets.get(l.productId)??0,returned=legacy?l.quantity:inspected.get(l.productId)??0,restocked=legacy?(o.legacyRestocked?l.quantity:0):saleable.get(l.productId)??0;
      const d=damaged.get(l.productId)??0,ds=discarded.get(l.productId)??0;
      const p=get(productMap,l.productId,()=>({productId:l.productId,name:l.name,article:l.article,size:l.size,color:l.color,orders:0,orderedUnits:0,shippedUnits:0,inspectedUnits:0,saleableUnits:0,damagedUnits:0,discardedUnits:0,netMerchandiseMinor:0,discountMinor:0}));
      p.orders++;p.orderedUnits+=l.quantity;p.discountMinor+=l.gross-net;p.shippedUnits+=o.state==='fulfilled'?l.quantity:0;p.inspectedUnits+=returned;p.saleableUnits+=restocked;p.damagedUnits+=d;p.discardedUnits+=ds;
      const recordedMerchandise=o.captured>0?(o.legacyRefund>0?0:net-(refunded.get(l.productId)??0)):0;
      p.netMerchandiseMinor+=recordedMerchandise;
      returns.inspectedUnits+=returned;returns.saleableUnits+=restocked;returns.damagedUnits+=d;returns.discardedUnits+=ds;
      if(costs&&o.state==='fulfilled'&&o.captured>0){
        const consumed=l.quantity-restocked,unit=costs.unitCosts.get(l.productId);
        const sku=get(skuCosts,l.productId,()=>({eligibleOrders:0,coveredOrders:0,netMerchandiseMinor:0,landedCostMinor:0,estimatedMerchandiseContributionMinor:0}));
        sku.eligibleOrders++;
        if(consumed>0&&unit===undefined)missingUnit=true;
        else{const used=consumed*(unit??0);landed+=used;sku.coveredOrders++;sku.netMerchandiseMinor+=recordedMerchandise;sku.landedCostMinor+=used;sku.estimatedMerchandiseContributionMinor+=recordedMerchandise-used;}
      }
    }
    if(costs&&o.state==='fulfilled'&&o.captured>0){
      profitability.eligibleOrders++;
      const packing=costs.packagingMinor,shipping=o.actualShipping??costs.shippingMinor;
      if(missingUnit)profitability.missingUnitCostOrders++;if(packing===null)profitability.missingPackagingOrders++;if(shipping===null)profitability.missingShippingOrders++;
      if(!missingUnit&&packing!==null&&shipping!==null){
        profitability.coveredOrders++;if(o.actualShipping===null)profitability.estimatedShippingOrders++;
        profitability.coveredNetMinor+=o.captured-o.refunded;profitability.landedCostMinor+=landed;profitability.packagingCostMinor+=packing;profitability.shippingCostMinor+=shipping;
        profitability.estimatedContributionMinor+=o.captured-o.refunded-landed-packing-shipping;
      }
    }
  }
  returns.reasons=[...reasons].map(([reason,cases])=>({reason,cases})).sort((a,b)=>b.cases-a.cases||a.reason.localeCompare(b.reason));
  const cashTotals={capturedMinor:0,refundedMinor:0,netMinor:0};
  for(const c of cash){const t=trend.get(period(c.day,f.granularity));if(!t)continue;t.cashCapturedMinor+=c.captured;t.cashRefundedMinor+=c.refunded;t.cashNetMinor+=c.captured-c.refunded;cashTotals.capturedMinor+=c.captured;cashTotals.refundedMinor+=c.refunded;cashTotals.netMinor+=c.captured-c.refunded;}
  const inventory=stock.map(s=>{const shipped=productMap.get(s.productId)?.shippedUnits??0;return {...s,shippedUnits:shipped,daysCover:shipped>0?Math.round(s.available*f.days/shipped*10)/10:null,status:s.available===0?'out':s.available<=f.lowStock?'low':'healthy'};}).sort((a,b)=>a.available-b.available||a.name.localeCompare(b.name));
  return {filters:f,asOf:new Date().toISOString(),governorates,summary:{...summary,averageCapturedOrderMinor:summary.capturedOrders?Math.round(summary.capturedMinor/summary.capturedOrders):null},cash:cashTotals,trend:[...trend.values()],
    products:[...productMap.values()].sort((a,b)=>b.netMerchandiseMinor-a.netMerchandiseMinor||a.productId-b.productId).map(p=>({...p,profitability:costs?skuCosts.get(p.productId)??null:null})),
    regions:[...regions].map(([governorate,s])=>({governorate,...s})).sort((a,b)=>b.netMinor-a.netMinor||a.governorate.localeCompare(b.governorate)),
    promotions:[...promos.values()].map(({stats:s,...p})=>({...p,...s})).sort((a,b)=>b.netMinor-a.netMinor||a.id-b.id),cod,returns,
    inventory:{items:inventory,skus:inventory.length,available:inventory.reduce((a,s)=>a+s.available,0),held:inventory.reduce((a,s)=>a+s.held,0),low:inventory.filter(s=>s.status==='low').length,out:inventory.filter(s=>s.status==='out').length},
    profitability:costs?profitability:null};
}
export type AnalyticsReport=ReturnType<typeof buildAnalytics>;
