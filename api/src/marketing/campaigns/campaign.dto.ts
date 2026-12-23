import { Type } from 'class-transformer';
import { ArrayMaxSize, ArrayMinSize, IsArray, IsDateString, IsIn, IsInt, IsObject, IsOptional, IsString, IsUrl, Matches, Max, MaxLength, Min, ValidateNested } from 'class-validator';

export const campaignStatuses = ['draft','active','completed','cancelled'] as const;
export const participantStatuses = ['planned','accepted','content_published','completed','withdrawn'] as const;
export type CampaignStatus = typeof campaignStatuses[number];
export type ParticipantStatus = typeof participantStatuses[number];
export class CampaignInput {
  @IsString() @MaxLength(150) name: string;
  @IsString() @MaxLength(500) objective: string;
  @IsOptional() @IsDateString({strict:true}) @Matches(/^\d{4}-\d{2}-\d{2}$/) startDate?: string|null;
  @IsOptional() @IsDateString({strict:true}) @Matches(/^\d{4}-\d{2}-\d{2}$/) endDate?: string|null;
  @IsInt() @Min(0) @Max(1000000000) budgetMinor: number;
  @IsOptional() @IsString() @MaxLength(2000) notes?: string|null;
}
export class CampaignQuery {
  @IsOptional() @IsString() @MaxLength(150) search?: string;
  @IsOptional() @IsIn(campaignStatuses) status?: CampaignStatus;
  @IsOptional() @Type(()=>Number) @Min(0) @Max(1000000) @IsInt() offset=0;
  @IsOptional() @Type(()=>Number) @Min(1) @Max(100) @IsInt() limit=25;
}
export class CampaignStatusInput {
  @IsIn(campaignStatuses) status: CampaignStatus;
}
export class ParticipantInput {
  @IsInt() @Min(1) @Max(2147483647) influencerId: number;
  @IsOptional() @IsString() @MaxLength(1000) deliverables?: string|null;
  @IsOptional() @IsString() @MaxLength(2000) notes?: string|null;
}
export class ParticipantUpdateInput {
  @IsIn(participantStatuses) status: ParticipantStatus;
  @IsOptional() @IsString() @MaxLength(1000) deliverables?: string|null;
  @IsOptional() @IsUrl({protocols:['https','http'],require_protocol:true,require_valid_protocol:true}) @MaxLength(2048) contentUrl?: string|null;
  @IsOptional() @IsString() @MaxLength(2000) notes?: string|null;
}
export class GiftLineInput {
  @IsInt() @Min(1) @Max(2147483647) warehouseId:number;
  @IsInt() @Min(1) @Max(2147483647) locationId:number;
  @IsInt() @Min(1) @Max(2147483647) productId:number;
  @IsInt() @Min(1) @Max(1000) quantity:number;
  @IsInt() @Min(0) @Max(1000000000) unitCostMinor:number;
}
export class GiftInput {
  @IsInt() @Min(1) @Max(2147483647) participantId:number;
  @IsInt() @Min(0) @Max(1000000000) shippingMinor:number;
  @IsOptional() @IsString() @MaxLength(2000) notes?:string|null;
  @IsArray() @ArrayMinSize(1) @ArrayMaxSize(20) @IsObject({each:true}) @ValidateNested({each:true}) @Type(()=>GiftLineInput) lines:GiftLineInput[];
}
export class GiftDispatchInput {
  @IsOptional() @IsString() @MaxLength(160) trackingReference?:string|null;
}
