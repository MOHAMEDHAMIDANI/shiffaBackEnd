import {
  IsBoolean,
  IsEnum,
  IsInt,
  IsNotEmpty,
  IsNumber,
  IsOptional,
  IsString,
  IsUUID,
  MaxLength,
  Min,
} from 'class-validator';
import { dosage_form, quantity_unit } from 'src/common/enum/all.enum';

export class CreatePrescriptionItemDto {
  @IsUUID()
  @IsOptional()
  prescriptionId?: string;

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
  @IsOptional()
  @MaxLength(100)
  dosage?: string;

  @IsString()
  @IsOptional()
  @MaxLength(500)
  medicationForm?: string;

  @IsString()
  @IsOptional()
  @MaxLength(500)
  dci?: string;

  @IsString()
  @IsOptional()
  @MaxLength(100)
  frequency?: string;

  @IsString()
  @IsOptional()
  @MaxLength(100)
  route?: string;

  @IsInt()
  @Min(1)
  @IsOptional()
  quantity?: number;

  @IsString()
  @IsOptional()
  @MaxLength(50)
  unit?: string;

  @IsEnum(quantity_unit)
  @IsOptional()
  quantityUnit?: quantity_unit;

  @IsString()
  @IsOptional()
  @MaxLength(100)
  qsp?: string;

  @IsInt()
  @Min(1)
  @IsOptional()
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

  @IsBoolean()
  @IsOptional()
  isPriorityMedication?: boolean;

  @IsString()
  @IsOptional()
  warnings?: string;

  @IsNumber({ maxDecimalPlaces: 2 })
  @Min(0)
  @IsOptional()
  unitPrice?: number;

  @IsNumber({ maxDecimalPlaces: 2 })
  @Min(0)
  @IsOptional()
  totalPrice?: number;

  @IsInt()
  @IsOptional()
  sequenceNumber?: number;
}
