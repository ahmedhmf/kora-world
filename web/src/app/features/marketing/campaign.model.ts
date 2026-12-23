import { CollaborationStatus } from './influencer.model';
export const campaignStatuses=['draft','active','completed','cancelled'] as const;
export type CampaignStatus=typeof campaignStatuses[number];
export type ParticipantStatus='planned'|'accepted'|'content_published'|'completed'|'withdrawn';
export type GiftStatus='draft'|'approved'|'dispatched'|'delivered'|'cancelled';
export interface CampaignInput {name:string;objective:string;startDate:string|null;endDate:string|null;budgetMinor:number;notes:string|null}
export interface Campaign extends CampaignInput {
  id:number;status:CampaignStatus;participantCount:number;committedMinor:number;dispatchedMinor:number;createdAt:string;updatedAt:string;
}
export interface CampaignPage {items:Campaign[];total:number;offset:number;limit:number}
export interface Participant {id:number;influencerId:number;influencerName:string;influencerStatus:CollaborationStatus;status:ParticipantStatus;deliverables:string|null;contentUrl:string|null;notes:string|null}
export interface ParticipantUpdate {status:ParticipantStatus;deliverables:string|null;contentUrl:string|null;notes:string|null}
export interface StockOption {productId:number;productName:string;articleNumber:string;warehouseId:number;warehouseName:string;locationId:number;locationCode:string;quantity:number;locationFree:number}
export interface GiftLineInput {productId:number;warehouseId:number;locationId:number;quantity:number;unitCostMinor:number}
export interface GiftLine extends GiftLineInput {id:number;productName:string;articleNumber:string;warehouseName:string;locationCode:string;movementId:string|null}
export interface GiftInput {participantId:number;shippingMinor:number;notes:string|null;lines:GiftLineInput[]}
export interface Gift extends GiftInput {id:number;influencerName:string;status:GiftStatus;totalMinor:number;trackingReference:string|null;createdAt:string;approvedAt:string|null;dispatchedAt:string|null;deliveredAt:string|null;lines:GiftLine[]}
export interface CampaignDetail {campaign:Campaign;participants:Participant[];gifts:Gift[]}
export interface CampaignForm {name:string;objective:string;startDate:string;endDate:string;budgetEGP:number|null;notes:string}
export interface GiftLineForm {productId:number;warehouseId:number;locationId:number;productName:string;articleNumber:string;warehouseName:string;locationCode:string;quantity:number|null;unitCostEGP:number|null}
export interface GiftForm {participantId:number|null;shippingEGP:number|null;notes:string;lines:GiftLineForm[]}
export function toMinor(value:number|null):number {
  if(value===null||!Number.isFinite(value)||value<0||value>10000000||Math.abs(value*100-Math.round(value*100))>0.00001)throw new Error('Enter valid EGP amounts with up to two decimals.');
  return Math.round(value*100);
}
export function campaignPayload(form:CampaignForm):CampaignInput{
  return {name:form.name.trim(),objective:form.objective.trim(),startDate:form.startDate||null,endDate:form.endDate||null,budgetMinor:toMinor(form.budgetEGP),notes:form.notes.trim()||null};
}
export function giftPayload(form:GiftForm):GiftInput{
  if(form.participantId===null||!form.lines.length)throw new Error('Select a participant and at least one product.');
  return {participantId:form.participantId,shippingMinor:toMinor(form.shippingEGP),notes:form.notes.trim()||null,lines:form.lines.map(l=>{
    if(l.quantity===null||!Number.isInteger(l.quantity)||l.quantity<1||l.quantity>1000)throw new Error('Enter whole positive quantities (maximum 1000).');
    return {productId:l.productId,warehouseId:l.warehouseId,locationId:l.locationId,quantity:l.quantity,unitCostMinor:toMinor(l.unitCostEGP)};
  })};
}
export function newCampaign():CampaignForm{return {name:'',objective:'',startDate:'',endDate:'',budgetEGP:null,notes:''};}
export function editCampaign(c:Campaign):CampaignForm{return {name:c.name,objective:c.objective,startDate:c.startDate||'',endDate:c.endDate||'',budgetEGP:c.budgetMinor/100,notes:c.notes||''};}
export function editGift(g:Gift):GiftForm{return {participantId:g.participantId,shippingEGP:g.shippingMinor/100,notes:g.notes||'',lines:g.lines.map(l=>({...l,unitCostEGP:l.unitCostMinor/100}))};}
export const participantTransitions:Record<ParticipantStatus,ParticipantStatus[]>={planned:['accepted','withdrawn'],accepted:['content_published','completed','withdrawn'],content_published:['completed','withdrawn'],completed:[],withdrawn:[]};
export function label(value:string):string{return value.replaceAll('_',' ').replace(/^./,c=>c.toUpperCase());}
