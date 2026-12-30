import { parseAnalyticsFilters, parseCostInput, period, periods, cairoDate } from './analytics-policy';
import { buildAnalytics, OrderFact, LineFact, CaseFact, CaseLine } from './analytics-report';
import { analyticsWorkbook } from './analytics-xlsx';
import { inflateRawSync } from 'node:zlib';

const now=new Date('2026-12-30T12:00:00Z');
const f=parseAnalyticsFilters({from:'2026-12-01',to:'2026-12-30',granularity:'month'},now);
const order:OrderFact={id:1,day:'2026-12-15',state:'fulfilled',shipment:'delivered',payment:'cod',governorate:'Cairo',subtotal:1001,discount:101,shipping:100,total:1000,captured:1000,refunded:225,legacyRefund:0,settledGross:null,settlementFee:null,actualShipping:80,legacyRestocked:null,expired:false,promoId:5,promoName:'=PROMO',promoCode:'PROMO',shippingDiscount:20};
const lines:LineFact[]=[{orderId:1,productId:10,name:'=SKU & كرة',article:'001',size:'5',color:'Red',quantity:2,gross:500},{orderId:1,productId:20,name:'Keeper',article:'002',size:'3',color:null,quantity:1,gross:501}];
const cases:CaseFact[]=[{id:'a',orderId:1,kind:'return',status:'completed',reason:'damaged',inspectionOrder:'1',refund:225,shippingRefund:0}];
const caseLines:CaseLine[]=[{caseId:'a',productId:10,quantity:1,saleable:1,damaged:0,discarded:0}];
const stock=[{productId:10,name:'A',article:'001',size:'5',color:'Red',allocated:5,held:1,available:4,listed:true},{productId:20,name:'B',article:'002',size:'3',color:null,allocated:2,held:2,available:0,listed:true}];
const costs={packagingMinor:10,shippingMinor:150,unitCosts:new Map([[10,100],[20,200]])};
const report=()=>buildAnalytics(f,[order],lines,cases,caseLines,[{day:'2026-12-05',captured:500,refunded:10}],stock,costs,['Cairo']);
function readZip(b:Buffer){const out=new Map<string,string>();let i=0;while(b.readUInt32LE(i)===0x04034b50){const size=b.readUInt32LE(i+18),nameLen=b.readUInt16LE(i+26),extra=b.readUInt16LE(i+28),start=i+30+nameLen+extra;out.set(b.subarray(i+30,i+30+nameLen).toString(),inflateRawSync(b.subarray(start,start+size)).toString());i=start+size;}return out;}
describe('commerce analytics',()=>{
  it('uses Cairo dates, Monday weeks, calendar months/years and zero-filled periods',()=>{
    expect(cairoDate(new Date('2026-12-30T22:30:00Z'))).toBe('2026-12-31');
    expect(period('2026-12-27','week')).toBe('2026-12-21');
    expect(period('2026-12-27','year')).toBe('2026-01-01');
    expect(periods(parseAnalyticsFilters({from:'2026-11-30',to:'2026-12-01',granularity:'month'},now))).toEqual(['2026-11-01','2026-12-01']);
    expect(()=>parseAnalyticsFilters({from:'2026-02-30'},now)).toThrow();
    expect(()=>parseAnalyticsFilters({from:'2020-01-01'},now)).toThrow();
    expect(()=>parseAnalyticsFilters({to:'2027-01-01'},now)).toThrow();
    expect(()=>parseAnalyticsFilters({payment:'unknown'},now)).toThrow();
    expect(()=>parseAnalyticsFilters({lowStock:'-1'},now)).toThrow();
    expect(()=>parseAnalyticsFilters({foo:'bar'},now)).toThrow();
  });
  it('keeps cohort collections and transaction-date cash independent; no refund duplication',()=>{
    const r=report();
    expect(r.summary).toMatchObject({orders:1,capturedMinor:1000,refundedMinor:225,netMinor:775,averageCapturedOrderMinor:1000});
    expect(r.cash).toEqual({capturedMinor:500,refundedMinor:10,netMinor:490});
    expect(r.trend[0]).toMatchObject({cashNetMinor:490,netMinor:775});
    expect(r.regions[0].netMinor).toBe(775);expect(r.promotions[0]).toMatchObject({orders:1,shippingDiscountMinor:20,netMinor:775});
    expect(r.products.reduce((sum,p)=>sum+p.netMerchandiseMinor,0)).toBe(675);
    expect(r.cod).toMatchObject({unsettledGrossMinor:1000,refundedMinor:225});
    expect(r.returns).toMatchObject({cases:1,completed:1,saleableUnits:1,inspectedUnits:1,refundMinor:225});
  });
  it('reverses saleable cost only and chooses actual shipping, not the fallback',()=>{
    expect(report().products.find(x=>x.productId===10)?.profitability).toMatchObject({coveredOrders:1,landedCostMinor:100,estimatedMerchandiseContributionMinor:125});
    expect(report().profitability).toMatchObject({eligibleOrders:1,coveredOrders:1,landedCostMinor:300,packagingCostMinor:10,shippingCostMinor:80,estimatedContributionMinor:385,estimatedShippingOrders:0});
    const r=buildAnalytics(f,[{...order,actualShipping:null}],lines,cases,[{...caseLines[0],saleable:0,damaged:1}],[],stock,costs,[]);
    expect(r.profitability).toMatchObject({landedCostMinor:400,shippingCostMinor:150,estimatedContributionMinor:215,estimatedShippingOrders:1});
  });
  it('does not present missing costs as free or leak profitability to staff',()=>{
    const r=buildAnalytics(f,[order],lines,cases,caseLines,[],stock,{...costs,unitCosts:new Map()},[]);
    expect(r.profitability).toMatchObject({eligibleOrders:1,coveredOrders:0,missingUnitCostOrders:1});
    expect(buildAnalytics(f,[order],lines,cases,caseLines,[],stock,null,[]).profitability).toBeNull();
    expect(r.inventory).toMatchObject({low:1,out:1,available:4});
    expect(r.inventory.items.find(x=>x.productId===10)?.daysCover).toBe(60);
  });
  it('does not count unpaid COD as captured or count failed shipments as collectible',()=>{
    const a={...order,captured:0,refunded:0,promoId:null,shipment:'delivered'}, b={...a,id:2,shipment:'failed'}, c={...a,id:3,shipment:'delivered',captured:1000,settledGross:1000,settlementFee:80};
    const r=buildAnalytics(f,[a,b,c],lines,[],[],[],[],null,[]);
    expect(r.cod).toMatchObject({orders:3,uncollectedOrders:1,uncollectedMinor:1000,deliveredUncollectedMinor:1000,collectedMinor:1000,settledGrossMinor:1000,settlementFeesMinor:80,settledNetMinor:920,unsettledGrossMinor:0});
  });
  it('matches cumulative S11 rounding across inspections and handles legacy full refunds',()=>{
    const second:CaseFact={...cases[0],id:'b',inspectionOrder:'2',refund:225};
    const r=buildAnalytics(f,[{...order,refunded:450}],lines,[second,cases[0]],[{...caseLines[0],caseId:'b'},...caseLines],[],[],null,[]);
    expect(r.products.find(x=>x.productId===10)?.netMerchandiseMinor).toBe(0);
    const old=buildAnalytics(f,[{...order,refunded:1000,legacyRefund:1000,shipment:'returned',legacyRestocked:true}],lines,[],[],[],[],costs,[]);
    expect(old.products.every(x=>x.netMerchandiseMinor===0)).toBe(true);
    expect(old.returns).toMatchObject({legacyReturnedOrders:1,inspectedUnits:3,saleableUnits:3,shippingRefundMinor:100});
  });
  it('validates explicit cost inputs and source notes',()=>{
    expect(parseCostInput({kind:'defaults',revision:1,packagingMinor:0,shippingMinor:null})).toMatchObject({packagingMinor:0,shippingMinor:null});
    expect(()=>parseCostInput({kind:'sku',revision:1,productId:10,amountMinor:100,sourceNote:''})).toThrow('source');
    expect(()=>parseCostInput({kind:'defaults',revision:1,packagingMinor:-1,shippingMinor:null})).toThrow();
    expect(()=>parseCostInput({kind:'defaults',revision:1,packagingMinor:0.1,shippingMinor:null})).toThrow();
  });
  it('exports real OOXML tabs with integer-derived numeric EGP and untrusted text as strings',()=>{
    const r=report(), files=readZip(analyticsWorkbook(r));
    expect(files.get('xl/workbook.xml')).toContain('Contribution estimate');
    expect(files.get('xl/worksheets/sheet3.xml')).toContain('=SKU &amp; كرة');
    expect(files.get('xl/worksheets/sheet3.xml')).toContain('t="inlineStr"');
    expect(files.get('xl/worksheets/sheet3.xml')).not.toContain('<f>');
    expect(files.get('xl/worksheets/sheet1.xml')).toContain('<v>7.75</v>');
    expect(readZip(analyticsWorkbook({...r,profitability:null})).get('xl/workbook.xml')).not.toContain('Contribution estimate');
  });
});
