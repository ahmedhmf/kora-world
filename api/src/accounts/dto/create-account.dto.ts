import {
  IsString,
  IsNotEmpty,
  IsOptional,
  IsEnum,
  IsNumber,
  Min,
  IsInt,
  IsIn,
  Max,
  IsArray,
  ValidateNested,
  IsEmail,
  IsBoolean,
} from 'class-validator';
import { Type } from 'class-transformer';

export enum AccountStatus {
  UNDER_DISCUSSION = 'under_discussion',
  ACTIVE = 'active',
  INACTIVE = 'inactive',
  SUSPENDED = 'suspended',
}

export enum CustomerType {
  RETAILER = 'Retailer',
  DISTRIBUTOR = 'Distributor',
  SPORTS_CLUB = 'Sports Club',
  SCHOOL_ACADEMY = 'School / Academy',
  CORPORATE = 'Corporate',
  OTHER = 'Other',
}

export class AccountContactDto {
  @IsString() @IsNotEmpty()
  name: string;

  @IsEmail() @IsOptional()
  email?: string;

  @IsString() @IsOptional()
  phone?: string;

  @IsString() @IsOptional()
  jobTitle?: string;

  @IsBoolean()
  isPrimary: boolean;
}

export class AccountAddressDto {
  @IsIn(['head_office', 'shop', 'warehouse', 'other'])
  type: 'head_office' | 'shop' | 'warehouse' | 'other';

  @IsString() @IsOptional()
  label?: string;

  @IsString() @IsOptional()
  street?: string;

  @IsString() @IsOptional()
  city?: string;

  @IsString() @IsOptional()
  zip?: string;

  @IsString() @IsOptional()
  country?: string;

  @IsBoolean()
  isPrimary: boolean;
}

export class CreateAccountDto {
  @IsString()
  @IsNotEmpty()
  companyName: string;

  @IsEnum(AccountStatus)
  @IsOptional()
  status?: AccountStatus;

  @IsEnum(CustomerType)
  @IsNotEmpty()
  customerType: CustomerType;

  @IsString()
  @IsOptional()
  website?: string;

  @IsArray()
  @ValidateNested({ each: true })
  @Type(() => AccountContactDto)
  @IsOptional()
  contacts?: AccountContactDto[];

  @IsString()
  @IsNotEmpty()
  primaryContactName: string;

  @IsEmail()
  @IsOptional()
  primaryContactEmail?: string;

  @IsString()
  @IsOptional()
  primaryContactPhone?: string;

  @IsArray()
  @ValidateNested({ each: true })
  @Type(() => AccountAddressDto)
  @IsOptional()
  addresses?: AccountAddressDto[];

  @IsString()
  @IsOptional()
  billingStreet?: string;

  @IsString()
  @IsOptional()
  billingCity?: string;

  @IsString()
  @IsOptional()
  billingZip?: string;

  @IsString()
  @IsOptional()
  billingCountry?: string;

  @IsString()
  @IsOptional()
  shippingStreet?: string;

  @IsString()
  @IsOptional()
  shippingCity?: string;

  @IsString()
  @IsOptional()
  shippingZip?: string;

  @IsString()
  @IsOptional()
  shippingCountry?: string;

  @IsString()
  @IsOptional()
  defaultCurrency?: string;

  @IsString()
  @IsOptional()
  paymentModel?: string;

  @IsIn(['fixed', 'percentage'])
  @IsOptional()
  consignmentPricingMethod?: 'fixed' | 'percentage';

  @IsNumber()
  @Min(0)
  @Max(100)
  @IsOptional()
  consignmentSharePercent?: number;

  @IsInt()
  @Min(1)
  @Max(28)
  @IsOptional()
  settlementDueDay?: number;

  @IsNumber()
  @Min(0)
  @Max(100)
  @IsOptional()
  upfrontPercent?: number;

  @IsIn(['Before delivery', 'On delivery', '30 days after delivery', '60 days after delivery'])
  @IsOptional()
  balanceDue?: string;

  @IsString()
  @IsOptional()
  paymentTerms?: string;

  @IsNumber()
  @Min(0)
  @IsOptional()
  creditLimit?: number;

  @IsString()
  @IsOptional()
  vatNumber?: string;

  @IsInt()
  @IsOptional()
  assignedSalesRepId?: number;

  @IsString()
  @IsOptional()
  remarks?: string;
}
