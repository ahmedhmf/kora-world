export interface AnalyticsFilters {from:string;to:string;granularity:'day'|'week'|'month'|'year';payment:string;governorate:string;lowStock:string}
export interface AnalyticsStats {orders:number;capturedOrders:number;fulfilled:number;delivered:number;cancelled:number;expired:number;failed:number;returned:number;bookedMinor:number;discountMinor:number;shippingMinor:number;capturedMinor:number;refundedMinor:number;netMinor:number}
export interface ProductPerformance {productId:number;name:string;article:string;size:string|null;color:string|null;orders:number;orderedUnits:number;shippedUnits:number;inspectedUnits:number;saleableUnits:number;damagedUnits:number;discardedUnits:number;netMerchandiseMinor:number;discountMinor:number;profitability:{eligibleOrders:number;coveredOrders:number;netMerchandiseMinor:number;landedCostMinor:number;estimatedMerchandiseContributionMinor:number}|null}
export interface InventoryPerformance {productId:number;name:string;article:string;size:string|null;color:string|null;allocated:number;held:number;available:number;listed:boolean;shippedUnits:number;daysCover:number|null;status:string}
export interface AnalyticsReport {
  filters:Omit<AnalyticsFilters,'lowStock'>&{lowStock:number;days:number};asOf:string;governorates:string[];
  summary:AnalyticsStats&{averageCapturedOrderMinor:number|null};cash:{capturedMinor:number;refundedMinor:number;netMinor:number};
  trend:(AnalyticsStats&{date:string;cashCapturedMinor:number;cashRefundedMinor:number;cashNetMinor:number})[];
  products:ProductPerformance[];regions:(AnalyticsStats&{governorate:string})[];
  promotions:(AnalyticsStats&{id:number;name:string;code:string|null;shippingDiscountMinor:number})[];
  cod:{orders:number;uncollectedOrders:number;uncollectedMinor:number;deliveredUncollectedMinor:number;collectedMinor:number;refundedMinor:number;unsettledGrossMinor:number;settledGrossMinor:number;settlementFeesMinor:number;settledNetMinor:number};
  returns:{cases:number;requested:number;approved:number;rejected:number;inspected:number;completed:number;exchanges:number;requestedUnits:number;inspectedUnits:number;saleableUnits:number;damagedUnits:number;discardedUnits:number;legacyReturnedOrders:number;refundedOrders:number;refundMinor:number;shippingRefundMinor:number;reasons:{reason:string;cases:number}[]};
  inventory:{items:InventoryPerformance[];skus:number;available:number;held:number;low:number;out:number};
  profitability:{eligibleOrders:number;coveredOrders:number;missingUnitCostOrders:number;missingPackagingOrders:number;missingShippingOrders:number;estimatedShippingOrders:number;coveredNetMinor:number;landedCostMinor:number;packagingCostMinor:number;shippingCostMinor:number;estimatedContributionMinor:number}|null;
}
export interface CostProduct {productId:number;name:string;article:string;size:string|null;color:string|null;active:boolean;amountMinor:number|null;sourceNote:string|null;updatedAt:string|null}
export interface AnalyticsCosts {revision:number;packagingMinor:number|null;shippingMinor:number|null;updatedAt:string;products:CostProduct[]}
export type AnalyticsCostInput = {kind:'defaults';revision:number;packagingMinor:number|null;shippingMinor:number|null}|{kind:'sku';revision:number;productId:number;amountMinor:number|null;sourceNote:string};
