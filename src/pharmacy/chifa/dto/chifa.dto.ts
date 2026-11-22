import { ApiProperty, ApiPropertyOptional, PartialType } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import {
  ArrayMaxSize,
  IsArray,
  IsBoolean,
  IsEnum,
  IsIn,
  IsInt,
  IsNumber,
  IsOptional,
  IsString,
  IsUUID,
  Matches,
  Max,
  MaxLength,
  Min,
  MinLength,
  ValidateNested,
} from 'class-validator';
import { BeneficiaryType, ClaimRejectionReason } from '../entity/chifa.entity';

const DATE = /^\d{4}-\d{2}-\d{2}$/;

export class InsuranceDto {
  @ApiPropertyOptional() @IsOptional() @IsUUID() patientId?: string;
  @ApiProperty() @IsString() @MinLength(2) @MaxLength(150) beneficiaryName: string;
  @ApiPropertyOptional({ enum: BeneficiaryType }) @IsOptional() @IsEnum(BeneficiaryType) beneficiaryType?: BeneficiaryType;
  @ApiPropertyOptional() @IsOptional() @IsString() @MaxLength(150) insuredName?: string;
  @ApiProperty() @IsUUID() organismId: string;
  @ApiProperty() @IsString() @MinLength(4) @MaxLength(30) insuredNumber: string;
  @ApiPropertyOptional() @IsOptional() @IsString() @MaxLength(30) cardNumber?: string;
  @ApiPropertyOptional({ enum: [80, 100] }) @IsOptional() @IsIn([80, 100]) defaultRate?: number;
  @ApiPropertyOptional() @IsOptional() @IsBoolean() isChronic?: boolean;
  @ApiPropertyOptional({ type: [String] }) @IsOptional() @IsArray() @ArrayMaxSize(10) @IsString({ each: true }) @MaxLength(100, { each: true }) chronicConditions?: string[];
  @ApiPropertyOptional() @IsOptional() @Matches(DATE) validUntil?: string;
  @ApiPropertyOptional() @IsOptional() @IsString() @MaxLength(30) phone?: string;
  @ApiPropertyOptional() @IsOptional() @IsString() @MaxLength(255) notes?: string;
}

export class UpdateInsuranceDto extends PartialType(InsuranceDto) {
  @ApiPropertyOptional() @IsOptional() @IsBoolean() isActive?: boolean;
}

export class InsuranceQueryDto {
  @ApiPropertyOptional({ description: 'Name, insured number or card number' }) @IsOptional() @IsString() @MaxLength(100) q?: string;
  @ApiPropertyOptional() @IsOptional() @Type(() => Number) @IsInt() @Min(1) page?: number;
}

export class UnclaimedQueryDto {
  @ApiPropertyOptional() @IsOptional() @IsUUID() organismId?: string;
  @ApiPropertyOptional() @IsOptional() @Matches(DATE) from?: string;
  @ApiPropertyOptional() @IsOptional() @Matches(DATE) to?: string;
}

export class CreateClaimDto {
  @ApiProperty() @IsUUID() organismId: string;
  @ApiProperty() @Matches(DATE) periodStart: string;
  @ApiProperty() @Matches(DATE) periodEnd: string;
  @ApiPropertyOptional({ type: [String] }) @IsOptional() @IsArray() @ArrayMaxSize(2000) @IsUUID('all', { each: true }) excludeSaleIds?: string[];
  @ApiPropertyOptional() @IsOptional() @IsString() @MaxLength(500) notes?: string;
}

export class ClaimQueryDto {
  @ApiPropertyOptional() @IsOptional() @IsString() @MaxLength(100) status?: string;
  @ApiPropertyOptional() @IsOptional() @IsUUID() organismId?: string;
  @ApiPropertyOptional() @IsOptional() @Type(() => Number) @IsInt() @Min(1) page?: number;
}

export class PaymentLineDto {
  @ApiProperty() @IsUUID() lineId: string;
  @ApiProperty({ enum: ['PAID', 'REJECTED'] }) @IsIn(['PAID', 'REJECTED']) status: 'PAID' | 'REJECTED';
  @ApiPropertyOptional({ description: 'Defaults to the claimed amount when PAID' }) @IsOptional() @Type(() => Number) @IsNumber() @Min(0) amountPaid?: number;
  @ApiPropertyOptional({ enum: ClaimRejectionReason }) @IsOptional() @IsEnum(ClaimRejectionReason) rejectionReason?: ClaimRejectionReason;
  @ApiPropertyOptional() @IsOptional() @IsString() @MaxLength(255) text?: string;
}

export class ClaimPaymentDto {
  @ApiProperty() @IsString() @MinLength(1) @MaxLength(100) reference: string;
  @ApiProperty() @Matches(DATE) paidAt: string;
  @ApiPropertyOptional({ type: [PaymentLineDto], description: 'Lines not listed are considered paid in full' })
  @IsOptional()
  @IsArray()
  @ArrayMaxSize(2000)
  @ValidateNested({ each: true })
  @Type(() => PaymentLineDto)
  lines?: PaymentLineDto[];
}

export class RejectedQueryDto {
  @ApiPropertyOptional() @IsOptional() @IsUUID() organismId?: string;
}

export class ExportFormatDto {
  @ApiPropertyOptional({ enum: ['csv', 'xlsx', 'pdf'] }) @IsOptional() @IsIn(['csv', 'xlsx', 'pdf']) format?: 'csv' | 'xlsx' | 'pdf';
}

export class WriteOffDto {
  @ApiProperty() @IsString() @MinLength(3) @MaxLength(255) reason: string;
}

export class SummaryQueryDto {
  @ApiPropertyOptional({ description: 'Months back for the rejection rate' }) @IsOptional() @Type(() => Number) @IsInt() @Min(1) @Max(24) months?: number;
}
