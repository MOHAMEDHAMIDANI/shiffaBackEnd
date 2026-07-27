import {
  IsArray,
  IsBoolean,
  IsDateString,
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
  prescription_status,
  prescription_type,
} from 'src/common/enum/all.enum';
import { CreatePrescriptionItemDto } from 'src/prescription_item/dto/create-prescription_item.dto';

export class CreatePrescriptionDto {
  @IsUUID()
  @IsOptional()
  userId?: string;

  @IsUUID()
  @IsOptional()
  patientId?: string;

  @IsUUID()
  @IsNotEmpty()
  doctorId: string;

  @IsUUID()
  @IsNotEmpty()
  clinicId: string;

  @IsUUID()
  @IsOptional()
  branchId?: string;

  @IsUUID()
  @IsOptional()
  appointmentId?: string;

  @IsUUID()
  @IsOptional()
  visitId?: string;

  @IsString()
  @IsOptional()
  @MaxLength(100)
  prescriptionNumber?: string;

  @IsEnum(prescription_type)
  @IsOptional()
  prescriptionType?: prescription_type;

  @IsDateString()
  @IsNotEmpty()
  prescriptionDate: string;

  @IsDateString()
  @IsOptional()
  expiryDate?: string;

  @IsEnum(prescription_status)
  @IsOptional()
  status?: prescription_status;

  @IsString()
  @IsOptional()
  diagnosis?: string;

  @IsString()
  @IsOptional()
  notes?: string;

  @IsString()
  @IsOptional()
  allergies?: string;

  @IsInt()
  @IsOptional()
  refillsAllowed?: number;

  @IsInt()
  @IsOptional()
  refillsUsed?: number;

  @IsBoolean()
  @IsOptional()
  isRenewable?: boolean;

  @IsInt()
  @IsOptional()
  @Min(0)
  numberOfRenewals?: number;

  @IsInt()
  @IsOptional()
  @Min(1)
  validityPeriodDays?: number;

  @IsBoolean()
  @IsOptional()
  isElectronic?: boolean;

  @IsString()
  @IsOptional()
  qrCode?: string;

  @IsString()
  @IsOptional()
  digitalSignature?: string;

  @IsBoolean()
  @IsOptional()
  isPrinted?: boolean;

  @IsDateString()
  @IsOptional()
  printedAt?: string;

  @IsBoolean()
  @IsOptional()
  isDispensed?: boolean;

  @IsDateString()
  @IsOptional()
  dispensedAt?: string;

  @IsString()
  @IsOptional()
  dispensedBy?: string;

  @IsUUID()
  @IsOptional()
  templateId?: string;

  @IsArray()
  @ValidateNested({ each: true })
  @Type(() => CreatePrescriptionItemDto)
  @IsOptional()
  items?: CreatePrescriptionItemDto[];
}
