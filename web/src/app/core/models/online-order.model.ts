export type OnlineOrderStatus='awaiting_payment'|'confirmed'|'fulfilled'|'cancelled'|'expired';
export type OnlinePaymentStatus='pending'|'paid'|'refunded';
export interface OrderSummary {
  id:number;orderNumber:string;customerName:string;currency:'EGP';totalMinor:number;paymentStatus:OnlinePaymentStatus;status:OnlineOrderStatus;
  createdAt:string;expiresAt:string;
}
export interface OnlineOrder extends OrderSummary {
  customerPhone:string;customerEmail:string|null;shippingAddress:string;shippingCity:string;shippingGovernorate:string;shippingCountry:'EG';
  subtotalMinor:number;shippingMinor:number;paymentReference:string|null;refundReference:string|null;cancelReason:string|null;
  reservationReference:string;updatedAt:string;
  lines:{productId:number;articleNumber:string;productName:string;sizeLabel:string|null;colorLabel:string|null;quantity:number;unitPriceMinor:number;lineTotalMinor:number;priceListCode:string}[];
  history:{action:string;occurredAt:string;actor:string|null}[];
  locations:{productId:number;warehouseName:string;locationCode:string;quantity:number}[];
}
export interface OnlineOrderInput {
  requestKey:string;customerName:string;customerPhone:string;customerEmail?:string;shippingAddress:string;shippingCity:string;shippingGovernorate:string;
  shippingMinor:number;items:{productId:number;quantity:number;expectedUnitPriceMinor:number}[];
}
export type OrderAction='confirm'|'cancel'|'refund-cancel'|'fulfill';
