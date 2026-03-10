import {
  IsArray,
  IsBoolean,
  IsEnum,
  IsInt,
  IsNotEmpty,
  IsNumber,
  IsOptional,
  IsString,
  Max,
  MaxLength,
  Min,
} from 'class-validator';
import { dosage_form } from 'src/common/enum/all.enum';

export class CreateMedicationCatalogDto {
  @IsString()
  @IsNotEmpty()
  @MaxLength(255)
  name: string;

  @IsString()
  @IsOptional()
  @MaxLength(255)
  nameAr?: string;

  @IsString()
  @IsOptional()
  @MaxLength(255)
  genericName?: string;

  @IsString()
  @IsOptional()
  @MaxLength(255)
  dciName?: string;

  @IsString()
  @IsOptional()
  @MaxLength(255)
  dciNameAr?: string;

  @IsArray()
  @IsString({ each: true })
  @IsOptional()
  dosageForms?: string[];

  @IsEnum(dosage_form)
  @IsOptional()
  primaryDosageForm?: dosage_form;

  @IsArray()
  @IsString({ each: true })
  @IsOptional()
  strengths?: string[];

  @IsString()
  @IsOptional()
  @MaxLength(100)
  primaryStrength?: string;

  @IsString()
  @IsOptional()
  @MaxLength(200)
  manufacturer?: string;

  @IsString()
  @IsOptional()
  description?: string;

  @IsString()
  @IsOptional()
  @MaxLength(100)
  therapeuticClass?: string;

  @IsString()
  @IsOptional()
  @MaxLength(50)
  atcCode?: string;

  @IsString()
  @IsOptional()
  @MaxLength(50)
  nomenclatureCode?: string;

  @IsNumber({ maxDecimalPlaces: 2 })
  @IsOptional()
  @Min(0)
  ppaPrice?: number;

  @IsNumber({ maxDecimalPlaces: 2 })
  @IsOptional()
  @Min(0)
  tarifReference?: number;

  @IsBoolean()
  @IsOptional()
  isReimbursable?: boolean;

  @IsInt()
  @IsOptional()
  @Min(0)
  @Max(100)
  reimbursementRate?: number;

  @IsBoolean()
  @IsOptional()
  isLocallyManufactured?: boolean;

  @IsBoolean()
  @IsOptional()
  isPsychotropic?: boolean;

  @IsInt()
  @IsOptional()
  @Min(0)
  minAge?: number;

  @IsBoolean()
  @IsOptional()
  isContraindicatedPregnancy?: boolean;

  @IsString()
  @IsOptional()
  @MaxLength(100)
  defaultRoute?: string;

  @IsString()
  @IsOptional()
  @MaxLength(200)
  defaultPosology?: string;

  @IsString()
  @IsOptional()
  @MaxLength(50)
  defaultUnit?: string;

  @IsBoolean()
  @IsOptional()
  isActive?: boolean;
}
