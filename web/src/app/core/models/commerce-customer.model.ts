export interface CommerceCustomer {id:string;name:string;email:string;phone:string|null;active:boolean;revision:number;verifiedAt:string;createdAt:string;orderCount:number}
export interface CustomerOrderSummary {id:number;orderNumber:string;createdAt:string;status:string;paymentStatus:string;totalMinor:number;shipmentStatus:string|null;refundedMinor:number}
export interface CustomerPage<T>{items:T[];nextOffset:number|null}
