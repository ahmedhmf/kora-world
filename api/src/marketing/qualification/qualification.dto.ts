import { Transform, Type } from 'class-transformer';
import { IsBoolean, IsIn, IsInt, IsNumber, IsOptional, IsString, IsUrl, Max, MaxLength, Min } from 'class-validator';
import { CollaborationStatus } from '../influencer.entity';

export class QualificationQuery {
  @IsOptional() @IsString() @MaxLength(150) search?: string;
  @IsOptional() @IsIn(Object.values(CollaborationStatus)) status?: CollaborationStatus;
  @IsOptional() @Type(() => Number) @IsInt() @Min(0) @Max(1000000) offset = 0;
  @IsOptional() @Type(() => Number) @IsInt() @Min(1) @Max(100) limit = 25;
}

export class QualificationInput {
  @IsOptional() @IsInt() @Min(0) @Max(5) relevance?: number | null;
  @IsOptional() @IsNumber({maxDecimalPlaces:2}) @Min(0) @Max(100) egyptAudiencePct?: number | null;
  @IsOptional() @IsNumber({maxDecimalPlaces:2}) @Min(0) @Max(100) engagementPct?: number | null;
  @IsOptional() @IsInt() @Min(0) @Max(5) quality?: number | null;
  @IsOptional() @IsInt() @Min(0) @Max(5) consistency?: number | null;
  @IsOptional() @IsBoolean() contactAvailable?: boolean | null;
  @IsOptional() @IsUrl({protocols:['https','http'],require_protocol:true,require_valid_protocol:true}) @MaxLength(2048) evidenceUrl?: string | null;
  @IsOptional() @IsString() @MaxLength(2000) reviewNotes?: string | null;
}

export const outreachLanguages = ['ar','en'] as const;
export const outreachChannels = ['instagram','tiktok','facebook','youtube','email','whatsapp','other'] as const;
export const outreachPurposes = ['initial','follow_up'] as const;
export const outreachOffers = ['product_trial','affiliate','both'] as const;
export type OutreachLanguage = typeof outreachLanguages[number];
export type OutreachChannel = typeof outreachChannels[number];
export type OutreachPurpose = typeof outreachPurposes[number];
export type OutreachOffer = typeof outreachOffers[number];
const trim = ({value}:{value:unknown}) => typeof value === 'string' ? value.trim() : value;

export class OutreachCreateInput {
  @IsIn(outreachLanguages) language: OutreachLanguage;
  @IsIn(outreachChannels) channel: OutreachChannel;
  @IsIn(outreachPurposes) purpose: OutreachPurpose;
  @IsIn(outreachOffers) offer: OutreachOffer;
  @IsOptional() @Transform(trim) @IsString() @MaxLength(500) contentNote?: string | null;
}
export class OutreachEditInput {
  @IsInt() @Min(1) revision: number;
  @IsOptional() @Transform(trim) @IsString() @MaxLength(200) subject?: string | null;
  @Transform(trim) @IsString() @MaxLength(4000) body: string;
}
export class OutreachActionInput {
  @IsInt() @Min(1) revision: number;
}
