import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import {
  ArrayMaxSize,
  ArrayMinSize,
  IsArray,
  IsEnum,
  IsIn,
  IsInt,
  IsOptional,
  IsString,
  IsUUID,
  Matches,
  Max,
  MaxLength,
  Min,
  ValidateIf,
  ValidateNested,
} from 'class-validator';
import { SalePaymentDto } from '../../sales/dto/sales.dto';
import { DispenseChannel, SubstitutionReason } from '../entity/dispensing.entity';

const DATE = /^\d{4}-\d{2}-\d{2}$/;

export class PatientSearchDto {
  @ApiPropertyOptional({ description: 'Patient phone number (any format) — this, or the full name' })
  @IsOptional()
  @IsString()
  @MaxLength(30)
  phone?: string;

  @ApiPropertyOptional({ description: 'Patient full name (2+ words, all must match) — this, or the phone' })
  @IsOptional()
  @IsString()
  @MaxLength(120)
  name?: string;

  @ApiPropertyOptional({ description: 'Year of birth (optional filter when several people share a phone)' })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1900)
  @Max(2100)
  birthYear: number;
}

export class DispenseLineDto {
  @ApiPropertyOptional({ description: 'Shiffa prescription line' }) @IsOptional() @IsUUID() itemId?: string;
  @ApiPropertyOptional({ description: 'Paper prescription line' }) @IsOptional() @IsUUID() externalItemId?: string;
  @ApiProperty() @IsUUID() productId: string;
  @ApiPropertyOptional({ description: 'Exact lot (scanned); otherwise FEFO' }) @IsOptional() @IsUUID() lotId?: string;
  @ApiProperty() @IsInt() @Min(1) @Max(1000) qty: number;
  @ApiPropertyOptional() @IsOptional() @IsInt() @Min(0) @Max(100) discountRate?: number;
  @ApiPropertyOptional({ enum: SubstitutionReason }) @IsOptional() @IsEnum(SubstitutionReason) substitutionReason?: SubstitutionReason;
  @ApiPropertyOptional() @IsOptional() @IsString() @MaxLength(255) notes?: string;
}

export class DispenseDto {
  @ApiPropertyOptional() @ValidateIf((o) => !o.externalPrescriptionId) @IsUUID() prescriptionId?: string;
  @ApiPropertyOptional() @ValidateIf((o) => !o.prescriptionId) @IsUUID() externalPrescriptionId?: string;
  @ApiProperty({ enum: DispenseChannel }) @IsEnum(DispenseChannel) channel: DispenseChannel;
  @ApiPropertyOptional({ description: 'Patient request being served (channel REQUEST)' }) @IsOptional() @IsUUID() requestId?: string;
  @ApiPropertyOptional({ description: 'Chifa: patient insurance (tiers payant)' }) @IsOptional() @IsUUID() patientInsuranceId?: string;

  @ApiProperty({ type: [DispenseLineDto] })
  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(50)
  @ValidateNested({ each: true })
  @Type(() => DispenseLineDto)
  lines: DispenseLineDto[];

  @ApiProperty({ type: [SalePaymentDto] })
  @IsArray()
  @ArrayMaxSize(5)
  @ValidateNested({ each: true })
  @Type(() => SalePaymentDto)
  payments: SalePaymentDto[];

  @ApiPropertyOptional({ description: 'Required when a controlled drug is dispensed' })
  @IsOptional()
  @IsString()
  @MaxLength(80)
  patientIdDocument?: string;

  @ApiPropertyOptional() @IsOptional() @IsString() @MaxLength(255) patientAddress?: string;
  @ApiPropertyOptional() @IsOptional() @IsString() @MaxLength(500) notes?: string;
}

export class ExternalItemDto {
  @ApiProperty() @IsString() @MaxLength(255) name: string;
  @ApiPropertyOptional() @IsOptional() @IsUUID() medicationId?: string;
  @ApiPropertyOptional() @IsOptional() @IsUUID() productId?: string;
  @ApiPropertyOptional() @IsOptional() @IsString() @MaxLength(100) dosage?: string;
  @ApiPropertyOptional() @IsOptional() @IsString() @MaxLength(150) frequency?: string;
  @ApiPropertyOptional() @IsOptional() @IsInt() @Min(1) @Max(365) durationDays?: number;
  @ApiProperty() @IsInt() @Min(1) @Max(100) quantity: number;
  @ApiPropertyOptional() @IsOptional() @IsString() @MaxLength(255) instructions?: string;
}

export class CreateExternalPrescriptionDto {
  @ApiProperty() @IsString() @MaxLength(150) prescriberName: string;
  @ApiPropertyOptional() @IsOptional() @IsString() @MaxLength(100) prescriberSpecialty?: string;
  @ApiPropertyOptional() @IsOptional() @IsString() @MaxLength(30) prescriberPhone?: string;
  @ApiPropertyOptional() @IsOptional() @IsString() @MaxLength(40) prescriberOrderNumber?: string;
  @ApiPropertyOptional() @IsOptional() @IsString() @MaxLength(150) prescriberFacility?: string;
  @ApiProperty({ example: '2026-11-10' }) @Matches(DATE) prescriptionDate: string;
  @ApiProperty() @IsString() @MaxLength(150) patientName: string;
  @ApiPropertyOptional() @IsOptional() @IsString() @MaxLength(30) patientPhone?: string;
  @ApiPropertyOptional() @IsOptional() @IsInt() @Min(1900) @Max(2100) patientBirthYear?: number;
  @ApiPropertyOptional() @IsOptional() @IsString() @MaxLength(500) notes?: string;

  @ApiProperty({ type: [ExternalItemDto] })
  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(30)
  @ValidateNested({ each: true })
  @Type(() => ExternalItemDto)
  items: ExternalItemDto[];
}

export class DispenseHistoryQueryDto {
  @ApiPropertyOptional() @IsOptional() @Matches(DATE) from?: string;
  @ApiPropertyOptional() @IsOptional() @Matches(DATE) to?: string;
  @ApiPropertyOptional() @IsOptional() @IsString() @MaxLength(60) q?: string;
  @ApiPropertyOptional() @IsOptional() @Type(() => Number) @IsInt() @Min(1) page?: number;
  @ApiPropertyOptional({ enum: ['csv', 'xlsx', 'pdf'] }) @IsOptional() @IsIn(['csv', 'xlsx', 'pdf']) format?: 'csv' | 'xlsx' | 'pdf';
}
