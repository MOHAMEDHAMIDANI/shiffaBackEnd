import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import {
  ArrayMaxSize,
  ArrayMinSize,
  IsArray,
  IsBoolean,
  IsEnum,
  IsIn,
  IsInt,
  IsNumber,
  IsObject,
  IsOptional,
  IsString,
  IsUUID,
  Matches,
  Max,
  MaxLength,
  Min,
  ValidateNested,
} from 'class-validator';
import { PaymentMethod, RefundMethod, SaleStatus, SaleType } from '../entity/sale.entity';

export class SaleLineDto {
  @ApiProperty() @IsUUID() productId: string;
  @ApiPropertyOptional({ description: 'Exact lot (scanned DataMatrix); otherwise FEFO' }) @IsOptional() @IsUUID() lotId?: string;
  @ApiProperty() @IsInt() @Min(1) @Max(10000) qty: number;
  @ApiPropertyOptional() @IsOptional() @IsNumber() @Min(0) @Max(100) discountRate?: number;
  @ApiPropertyOptional({ description: 'Price override (PHARMACY_PRICING)' }) @IsOptional() @IsNumber() @Min(0) unitPrice?: number;
  /** Set by prescription dispensing (not by the POS) */
  @ApiPropertyOptional() @IsOptional() @IsUUID() prescriptionItemId?: string;
  /** Chifa: the line treats the patient's chronic condition (100%). Defaults to the insurance's chronic flag. */
  @ApiPropertyOptional() @IsOptional() @IsBoolean() chronic?: boolean;
}

export class SalePaymentDto {
  @ApiProperty({ enum: PaymentMethod }) @IsEnum(PaymentMethod) method: PaymentMethod;
  @ApiProperty() @IsNumber() @Min(0.01) amount: number;
  @ApiPropertyOptional({ description: 'Cash handed over (change computed)' }) @IsOptional() @IsNumber() @Min(0) tendered?: number;
  @ApiPropertyOptional() @IsOptional() @IsString() @MaxLength(100) reference?: string;
}

export class QuoteSaleDto {
  @ApiProperty({ type: [SaleLineDto] })
  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(200)
  @ValidateNested({ each: true })
  @Type(() => SaleLineDto)
  lines: SaleLineDto[];

  @ApiPropertyOptional({ description: 'Chifa: insurance of the patient (tiers payant)' }) @IsOptional() @IsUUID() patientInsuranceId?: string;
}

export class CreateSaleDto extends QuoteSaleDto {
  @ApiProperty({ type: [SalePaymentDto] })
  @IsArray()
  @ArrayMaxSize(5)
  @ValidateNested({ each: true })
  @Type(() => SalePaymentDto)
  payments: SalePaymentDto[];

  @ApiPropertyOptional() @IsOptional() @IsString() @MaxLength(150) customerName?: string;
  @ApiPropertyOptional() @IsOptional() @IsString() @MaxLength(30) customerPhone?: string;
  @ApiPropertyOptional() @IsOptional() @IsUUID() patientId?: string;
  @ApiPropertyOptional() @IsOptional() @IsString() @MaxLength(255) notes?: string;
  @ApiPropertyOptional({ description: 'Held cart being finalized (deleted on success)' }) @IsOptional() @IsUUID() heldSaleId?: string;
  @ApiPropertyOptional({ description: 'Customer credit account (required for a CREDIT payment)' }) @IsOptional() @IsUUID() customerAccountId?: string;
  @ApiPropertyOptional({ description: 'Pharmacist reason to go over the credit limit (audited)' }) @IsOptional() @IsString() @MaxLength(200) creditOverrideReason?: string;
}

export class HoldSaleDto {
  @ApiPropertyOptional() @IsOptional() @IsString() @MaxLength(100) label?: string;
  @ApiProperty({ description: 'Free-form cart snapshot from the POS' }) @IsObject() cart: Record<string, unknown>;
}

export class VoidSaleDto {
  @ApiProperty() @IsString() @MaxLength(255) reason: string;
}

export class SaleQueryDto {
  @ApiPropertyOptional() @IsOptional() @Matches(/^\d{4}-\d{2}-\d{2}$/) from?: string;
  @ApiPropertyOptional() @IsOptional() @Matches(/^\d{4}-\d{2}-\d{2}$/) to?: string;
  @ApiPropertyOptional({ enum: SaleType }) @IsOptional() @IsEnum(SaleType) type?: SaleType;
  @ApiPropertyOptional({ enum: SaleStatus }) @IsOptional() @IsEnum(SaleStatus) status?: SaleStatus;
  @ApiPropertyOptional({ enum: PaymentMethod }) @IsOptional() @IsEnum(PaymentMethod) method?: PaymentMethod;
  @ApiPropertyOptional() @IsOptional() @IsUUID() userId?: string;
  @ApiPropertyOptional() @IsOptional() @IsUUID() cashSessionId?: string;
  @ApiPropertyOptional({ description: 'Sale number or customer' }) @IsOptional() @IsString() @MaxLength(60) q?: string;
  @ApiPropertyOptional() @IsOptional() @Type(() => Number) @IsInt() @Min(1) page?: number;
  @ApiPropertyOptional() @IsOptional() @Type(() => Number) @IsInt() @Min(1) @Max(100) limit?: number;
  @ApiPropertyOptional({ enum: ['csv', 'xlsx', 'pdf'] }) @IsOptional() @IsIn(['csv', 'xlsx', 'pdf']) format?: 'csv' | 'xlsx' | 'pdf';
}

export class ReturnItemDto {
  @ApiProperty() @IsUUID() saleItemId: string;
  @ApiProperty() @IsInt() @Min(1) @Max(10000) qty: number;
  @ApiPropertyOptional({ default: true }) @IsOptional() @IsBoolean() restock?: boolean;
}

export class CreateCustomerReturnDto {
  @ApiProperty() @IsUUID() saleId: string;
  @ApiProperty() @IsString() @MaxLength(255) reason: string;
  @ApiPropertyOptional({ enum: RefundMethod }) @IsOptional() @IsEnum(RefundMethod) refundMethod?: RefundMethod;

  @ApiProperty({ type: [ReturnItemDto] })
  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(200)
  @ValidateNested({ each: true })
  @Type(() => ReturnItemDto)
  items: ReturnItemDto[];
}

export class ReturnQueryDto {
  @ApiPropertyOptional() @IsOptional() @Matches(/^\d{4}-\d{2}-\d{2}$/) from?: string;
  @ApiPropertyOptional() @IsOptional() @Matches(/^\d{4}-\d{2}-\d{2}$/) to?: string;
  @ApiPropertyOptional() @IsOptional() @Type(() => Number) @IsInt() @Min(1) page?: number;
}
