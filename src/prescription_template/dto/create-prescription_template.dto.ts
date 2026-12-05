import { IsSpecialtyKey } from 'src/specialty/catalog/is-specialty-key.decorator';
import {
  IsArray,
  IsBoolean,
  IsEnum,
  IsInt,
  IsNotEmpty,
  IsOptional,
  IsString,
  IsUUID,
  MaxLength,
  Min,
  ValidateNested,
} from 'class-validator';
import { Type } from 'class-transformer';
import {
  medical_specialty,
  prescription_type,
  dosage_form,
} from 'src/common/enum/all.enum';

export class CreateTemplateItemDto {
  @IsUUID()
  @IsOptional()
  medicationId?: string;

  @IsString()
  @IsNotEmpty()
  @MaxLength(255)
  medicationName: string;

  @IsString()
  @IsOptional()
  @MaxLength(255)
  medicationNameAr?: string;

  @IsEnum(dosage_form)
  @IsOptional()
  dosageForm?: dosage_form;

  @IsString()
  @IsNotEmpty()
  @MaxLength(100)
  dosage: string;

  @IsString()
  @IsNotEmpty()
  @MaxLength(100)
  strength: string;

  @IsString()
  @IsNotEmpty()
  @MaxLength(200)
  posology: string;

  @IsString()
  @IsOptional()
  @MaxLength(200)
  posologyAr?: string;

  @IsString()
  @IsNotEmpty()
  @MaxLength(100)
  route: string;

  @IsInt()
  @Min(1)
  quantity: number;

  @IsString()
  @IsNotEmpty()
  @MaxLength(50)
  unit: string;

  @IsString()
  @IsOptional()
  @MaxLength(100)
  qsp?: string;

  @IsInt()
  @IsOptional()
  @Min(1)
  durationDays?: number;

  @IsString()
  @IsOptional()
  instructions?: string;

  @IsString()
  @IsOptional()
  instructionsAr?: string;

  @IsBoolean()
  @IsOptional()
  isGenericAllowed?: boolean;

  @IsInt()
  @IsOptional()
  sequenceNumber?: number;
}

export class CreatePrescriptionTemplateDto {
  @IsString()
  @IsNotEmpty()
  @MaxLength(200)
  name: string;

  @IsString()
  @IsOptional()
  @MaxLength(200)
  nameAr?: string;

  @IsSpecialtyKey()
  @IsNotEmpty()
  specialty: medical_specialty;

  @IsEnum(prescription_type)
  @IsOptional()
  prescriptionType?: prescription_type;

  @IsString()
  @IsOptional()
  description?: string;

  @IsString()
  @IsOptional()
  diagnosis?: string;

  @IsString()
  @IsOptional()
  diagnosisAr?: string;

  @IsString()
  @IsOptional()
  notes?: string;

  @IsInt()
  @IsOptional()
  @Min(1)
  defaultDurationDays?: number;

  @IsBoolean()
  @IsOptional()
  isRenewable?: boolean;

  @IsInt()
  @IsOptional()
  numberOfRenewals?: number;

  @IsInt()
  @IsOptional()
  validityPeriodDays?: number;

  @IsUUID()
  @IsOptional()
  createdByDoctorId?: string;

  @IsUUID()
  @IsOptional()
  clinicId?: string;

  @IsBoolean()
  @IsOptional()
  isGlobal?: boolean;

  @IsArray()
  @ValidateNested({ each: true })
  @Type(() => CreateTemplateItemDto)
  @IsOptional()
  items?: CreateTemplateItemDto[];
}
