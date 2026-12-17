export interface CommerceOverview {
  orders:{recentOrders:number;awaitingPayment:number;awaitingDispatch:number;inTransit:number;failedDelivery:number;paymentReview:number;codUncollectedMinor:number};
  money:{capturedMinor:number;refundedMinor:number;codUnsettledGrossMinor:number};
  catalog:{published:number;drafts:number;archived:number};
  inventory:{skus:number;available:number;held:number;low:number;out:number};
  settings:{catalogEnabled:boolean;checkoutEnabled:boolean;turnstileConfigured:boolean};
}
export interface CommerceListingRow {
  kind:'sku'|'group';id:number;label:string;state:'draft'|'published'|'archived'|'missing';
  slug:string|null;category:string|null;selected:number;variants:number;issues:string[];ready:boolean;
}
export interface CommerceInventoryRow {
  id:number;name:string;articleNumber:string;size:string|null;color:string|null;allocated:number;held:number;available:number;listed:boolean;
}
export interface CommercePage<T> {items:T[];nextOffset:number|null}
