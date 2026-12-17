import {
  IsString,
  IsNotEmpty,
  IsOptional,
  IsInt,
  IsEmail,
  Min,
  IsIn,
  IsArray,
  ValidateNested,
  IsBoolean,
  IsEnum,
} from 'class-validator';
import { Type } from 'class-transformer';
import { SupplierStatus } from '../entities/supplier-status.enum';

export class SupplierContactDto {
  @IsString()
  @IsNotEmpty()
  name: string;

  @IsEmail()
  @IsNotEmpty()
  email: string;

  @IsString()
  @IsOptional()
  phone?: string;

  @IsString()
  @IsOptional()
  role?: string;

  @IsBoolean()
  @IsOptional()
  sendInfo?: boolean;

  @IsBoolean()
  @IsOptional()
  sendPo?: boolean;
}

export class SupplierLeadTimeTierDto {
  @IsInt() @Min(1)
  minQuantity: number;

  @IsInt() @Min(1) @IsOptional()
  maxQuantity?: number | null;

  @IsInt() @Min(1)
  leadTimeDays: number;
}

export class CreateSupplierDto {
  @IsString()
  @IsNotEmpty()
  name: string;

  @IsString()
  @IsNotEmpty()
  country: string;

  @IsArray()
  @ValidateNested({ each: true })
  @Type(() => SupplierContactDto)
  contacts: SupplierContactDto[];

  @IsString()
  @IsOptional()
  paymentTerms?: string;

  @IsInt()
  @Min(1)
  @IsOptional()
  leadTimeDays?: number;

  @IsArray()
  @ValidateNested({ each: true })
  @Type(() => SupplierLeadTimeTierDto)
  @IsOptional()
  leadTimeTiers?: SupplierLeadTimeTierDto[];

  @IsString()
  @IsNotEmpty()
  @IsIn(['USD', 'EUR', 'EGP'])
  currency: string;

  @IsString()
  @IsOptional()
  notes?: string;

  @IsOptional()
  @IsEnum(SupplierStatus)
  relationshipStatus?: SupplierStatus;
}
