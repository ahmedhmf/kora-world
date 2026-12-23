import { CollaborationStatus, Influencer } from './influencer.model';
export interface AssessmentInput {
  relevance:number|null; egyptAudiencePct:number|null; engagementPct:number|null;
  quality:number|null; consistency:number|null; contactAvailable:boolean|null;
  evidenceUrl:string|null; reviewNotes:string|null;
}
export interface Qualification extends AssessmentInput {
  id:number; name:string; country:string; city:string|null; category:string|null; status:CollaborationStatus;
  score:number; coverage:number; effectiveContact:boolean|null; reviewedAt:string|null;
  aiRelevance:number|null; aiReason:string|null; aiSourceUrl:string|null;
}
export interface QualificationPage {items:Qualification[];total:number;offset:number;limit:number}
export const channels=['instagram','tiktok','facebook','youtube','email','whatsapp','other'] as const;
export type OutreachChannel = typeof channels[number];
export interface DraftInput {
  language:'ar'|'en'; channel:OutreachChannel; purpose:'initial'|'follow_up';
  offer:'product_trial'|'affiliate'|'both'; contentNote:string;
}
export interface OutreachMessage extends Omit<DraftInput,'contentNote'> {
  id:number; influencerId:number; contentNote:string|null; subject:string|null; body:string;
  status:'draft'|'approved'|'sent'|'discarded'; revision:number; createdAt:string; updatedAt:string; approvedAt:string|null; sentAt:string|null;
}
export interface QualificationDetail {creator:Influencer;qualification:Qualification;messages:OutreachMessage[]}
export function assessmentFrom(value:Qualification):AssessmentInput {
  const {relevance,egyptAudiencePct,engagementPct,quality,consistency,contactAvailable,evidenceUrl,reviewNotes}=value;
  return {relevance,egyptAudiencePct,engagementPct,quality,consistency,contactAvailable,evidenceUrl,reviewNotes};
}
export function assessmentPayload(value:AssessmentInput):AssessmentInput {
  return {...value,evidenceUrl:value.evidenceUrl?.trim()||null,reviewNotes:value.reviewNotes?.trim()||null};
}
export function newDraft():DraftInput {
  return {language:'ar',channel:'instagram',purpose:'initial',offer:'both',contentNote:''};
}
