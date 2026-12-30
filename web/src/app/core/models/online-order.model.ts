export type OnlineOrderStatus='awaiting_payment'|'confirmed'|'fulfilled'|'cancelled'|'expired';
export type OnlinePaymentStatus='pending'|'paid'|'refunded';
export interface OrderSummary {
  id:number;orderNumber:string;customerName:string;currency:'EGP';totalMinor:number;paymentStatus:OnlinePaymentStatus;status:OnlineOrderStatus;
  createdAt:string;expiresAt:string;guestOrder?:boolean;paymentMethod?:'prepaid'|'cod';shipmentStatus?:string|null;
}
export interface OnlineOrder extends OrderSummary {
  customerPhone:string;customerEmail:string|null;shippingAddress:string;shippingCity:string;shippingGovernorate:string;shippingCountry:'EG';
  subtotalMinor:number;discountMinor?:number;shippingMinor:number;paymentReference:string|null;refundReference:string|null;cancelReason:string|null;
  reservationReference:string;updatedAt:string;shippingMode?:'manual'|'zone';shippingWorkflow?:boolean;
  shipment?:{status:string;courier:string|null;trackingNumber:string|null;failureReason:string|null;returnNote:string|null;restocked:boolean|null;packedAt:string;dispatchedAt:string|null;outForDeliveryAt?:string|null;deliveredAt:string|null;returnedAt:string|null}|null;
  returnsManaged?:boolean;
  shippingBooking?:{id:string;providerName:string;trackingNumber:string;status:string}|null;
  payments?:{id:number;kind:'capture'|'refund';provider:string;reference:string;amountMinor:number;currency:'EGP';source:string;recordedAt:string;actor:string|null}[];
  testCheckoutAvailable?:boolean;
  confirmationEmail?:{status:'queued'|'sending'|'sent'|'failed'|'review'|'cancelled';attempts:number;updatedAt:string;failureCode:string|null}|null;
  bundle?:{nameEn:string;nameAr:string;sets:number;discountMinor:number}|null;
  promotion?:{name:string;code:string|null;discountMinor:number;shippingDiscountMinor:number}|null;
  shippingEmails?:{event:string;status:'queued'|'sending'|'sent'|'failed'|'review'|'cancelled';attempts:number;updatedAt:string;failureCode:string|null}[];
  paymentAttempt?:{provider:string;status:string;providerOrderId:string|null;createdAt:string}|null;
  paymentEvents?:{reference:string;amountMinor:number;currency:string;outcome:string;receivedAt:string}[];
  codSettlement?:{courier:string;reference:string;grossMinor:number;feeMinor:number;netMinor:number;recordedAt:string;actor:string|null}|null;
  lines:{productId:number;articleNumber:string;productName:string;sizeLabel:string|null;colorLabel:string|null;quantity:number;unitPriceMinor:number;lineTotalMinor:number;priceListCode:string}[];
  history:{action:string;occurredAt:string;actor:string|null}[];
  locations:{productId:number;warehouseName:string;locationCode:string;quantity:number}[];
}
export interface OnlineOrderInput {
  requestKey:string;customerName:string;customerPhone:string;customerEmail?:string;shippingAddress:string;shippingCity:string;shippingGovernorate:string;
  shippingMinor:number;shippingMode?:'manual'|'zone';paymentMethod?:'prepaid'|'cod';items:{productId:number;quantity:number;expectedUnitPriceMinor:number}[];
}
export type OrderAction='cod-settlement'|'confirm'|'cancel'|'refund-cancel'|'fulfill'|'pack'|'dispatch'|'out-for-delivery'|'deliver'|'fail'|'return'|'refund-return';
export interface ShippingRegion {value:string;nameEn:string;nameAr:string}
export interface ShippingCountry {code:'EG';nameEn:string;nameAr:string;regions:ShippingRegion[]}
export interface ShippingRate {country?:'EG';regionName?:string|null;id:number;governorate:string;rateMinor:number;freeFromMinor:number|null;active:boolean;revision:number}

export type ShippingMode='internal'|'external_manual';
export interface ShippingProvider {code:string;name:string;mode:ShippingMode;active:boolean;revision:number}
export interface ShippingBooking {id:string;orderId:number;providerCode:string;providerName:string;mode:ShippingMode;trackingNumber:string;bookingReference:string|null;status:'booked'|'handed_off'|'cancelled';estimatedDelivery:string|null;pickupStatus:'not_requested'|'requested'|'scheduled';pickupDate:string|null;pickupReference:string|null;cancelReference:string|null;actualCostMinor:number|null;costReference:string|null;revision:number;createdAt:string;updatedAt:string}
