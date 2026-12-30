export interface SupportRow{id:string;reference:string;category:string;subject:string;status:string;priority:string;name:string;email:string;phone:string|null;locale:'en'|'ar';customerId:string|null;orderId:number|null;returnId:string|null;assignedTo:number|null;assignedName:string|null;revision:number;verifiedAt:string|null;createdAt:string;updatedAt:string;firstResponseAt:string|null;resolvedAt:string|null;orderStatus:string|null;shipmentStatus:string|null;returnStatus:string|null}
export interface SupportDetail extends SupportRow{
 messages:{id:string;kind:'customer'|'staff'|'note';body:string;createdAt:string;actorName:string|null}[];
 events:{id:string;action:string;detail:Record<string,unknown>;createdAt:string;actorName:string|null}[];
 emails:{id:string;kind:string;status:string;createdAt:string}[];
}
export interface SupportStats{active:number;pendingVerification:number;unassigned:number;urgent:number;resolved30d:number;responseHours:number|null;resolutionHours:number|null}
