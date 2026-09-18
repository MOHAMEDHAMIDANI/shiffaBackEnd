import {
  IsArray,
  IsBoolean,
  IsEnum,
  IsNotEmpty,
  IsObject,
  IsOptional,
  IsString,
  MaxLength,
} from 'class-validator';
import { catalog_item_type } from 'src/common/enum/all.enum';

export class CreateMedicalCatalogDto {
  @IsEnum(catalog_item_type)
  @IsNotEmpty()
  type: catalog_item_type;

  @IsString()
  @IsOptional()
  @MaxLength(50)
  code?: string;

  @IsString()
  @IsOptional()
  @MaxLength(20)
  codeSystem?: string;

  @IsString()
  @IsNotEmpty()
  labelFr: string;

  @IsString()
  @IsOptional()
  labelAr?: string;

  @IsString()
  @IsOptional()
  labelEn?: string;

  @IsArray()
  @IsOptional()
  synonyms?: string[];

  @IsObject()
  @IsOptional()
  payload?: Record<string, any>;

  @IsString()
  @IsOptional()
  @MaxLength(100)
  category?: string;

  @IsEnum(['ACTIVE', 'ARCHIVED'])
  @IsOptional()
  status?: string;

  @IsBoolean()
  @IsOptional()
  isActive?: boolean;
}
