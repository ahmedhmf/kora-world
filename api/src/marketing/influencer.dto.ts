import { Transform, Type } from 'class-transformer';
import { ArrayMaxSize, IsArray, IsBoolean, IsEmail, IsEnum, IsInt, IsNotEmpty, IsObject, IsOptional, IsString, IsUrl, Matches, Max, MaxLength, Min, ValidateNested } from 'class-validator';
import { CollaborationStatus, SocialPlatform } from './influencer.entity';

const trim = ({ value }: { value: unknown }) => typeof value === 'string' ? value.trim() : value;
const urlOptions = { protocols: ['https', 'http'], require_protocol: true, require_valid_protocol: true };

export class InfluencerProfileInput {
  @IsEnum(SocialPlatform)
  platform: SocialPlatform;

  @Transform(({ value }) => typeof value === 'string' ? value.trim().replace(/^@/, '').toLowerCase() : value)
  @IsString()
  @Matches(/^[^\s/@?#]+$/)
  @MaxLength(150)
  username: string;

  @Transform(trim)
  @IsUrl(urlOptions)
  @MaxLength(2048)
  profileUrl: string;

  @IsOptional()
  @IsInt()
  @Min(0)
  @Max(2147483647)
  followers?: number | null;

  @IsOptional()
  @Transform(trim)
  @IsUrl(urlOptions)
  @MaxLength(2048)
  sourceUrl?: string | null;

  @IsBoolean()
  verified: boolean;
}

export class InfluencerInput {
  @Transform(trim)
  @IsString()
  @IsNotEmpty()
  @MaxLength(150)
  name: string;

  @Transform(({ value }) => typeof value === 'string' ? value.trim().toUpperCase() : value)
  @Matches(/^[A-Z]{2}$/)
  country: string;

  @IsOptional()
  @Transform(trim)
  @IsString()
  @MaxLength(100)
  city?: string | null;

  @IsOptional()
  @Transform(trim)
  @IsString()
  @MaxLength(100)
  category?: string | null;

  @IsOptional()
  @Transform(trim)
  @IsEmail()
  @MaxLength(254)
  businessEmail?: string | null;

  @IsOptional()
  @IsString()
  @MaxLength(5000)
  notes?: string | null;

  @IsEnum(CollaborationStatus)
  status: CollaborationStatus;

  @IsArray()
  @ArrayMaxSize(20)
  @IsObject({ each: true })
  @ValidateNested({ each: true })
  @Type(() => InfluencerProfileInput)
  profiles: InfluencerProfileInput[];
}

export class InfluencerQuery {
  @IsOptional()
  @Transform(trim)
  @IsString()
  @MaxLength(150)
  search?: string;

  @IsOptional()
  @IsEnum(CollaborationStatus)
  status?: CollaborationStatus;

  @IsOptional()
  @IsEnum(SocialPlatform)
  platform?: SocialPlatform;

  @IsOptional()
  @Matches(/^[A-Z]{2}$/)
  country?: string;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(0)
  @Max(2147483647)
  minFollowers?: number;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(0)
  @Max(2147483647)
  maxFollowers?: number;

  @IsOptional()
  @IsEnum({ verified: 'verified', unverified: 'unverified' })
  verification?: 'verified' | 'unverified';

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(0)
  @Max(1000000)
  offset = 0;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(100)
  limit = 25;
}
