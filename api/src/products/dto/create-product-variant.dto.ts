import { Type } from 'class-transformer';
import { IsDefined, IsInt, IsObject, IsOptional, IsPositive, IsString, MaxLength, ValidateIf, ValidateNested } from 'class-validator';
import { CreateProductDto } from './create-product.dto';

export class CreateProductVariantDto {
  // null explicitly means the source is currently standalone.
  @ValidateIf((_o, v) => v !== null)
  @IsInt()
  @IsPositive()
  expectedGroupId: number | null;

  @IsString()
  @MaxLength(150)
  @IsOptional()
  groupName?: string;

  @IsString()
  @MaxLength(80)
  @IsOptional()
  sourceColorLabel?: string;

  @IsString()
  @MaxLength(40)
  @IsOptional()
  sizeLabel?: string;

  @IsString()
  @MaxLength(80)
  @IsOptional()
  colorLabel?: string;

  @IsDefined()
  @IsObject()
  @ValidateNested()
  @Type(() => CreateProductDto)
  product: CreateProductDto;
}
