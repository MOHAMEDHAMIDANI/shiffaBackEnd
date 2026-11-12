import { ApiPropertyOptional } from '@nestjs/swagger';
import { IsBoolean, IsEnum, IsInt, IsNumber, IsOptional, IsString, Max, MaxLength, Min } from 'class-validator';
import { PriceRounding, ReceiptPaper } from '../pharmacy-settings.entity';

/** Fields that change prices or Chifa amounts need PHARMACY_PRICING (see service). */
export const PRICING_FIELDS = [
  'shpAmount',
  'defaultMarginRate',
  'defaultTvaRate',
  'priceRounding',
  'maxCounterDiscount',
  'shpReimbursed',
] as const;

export class UpdatePharmacySettingsDto {
  @ApiPropertyOptional() @IsOptional() @IsNumber() @Min(0) shpAmount?: number;
  @ApiPropertyOptional() @IsOptional() @IsNumber() @Min(0) @Max(500) defaultMarginRate?: number;
  @ApiPropertyOptional() @IsOptional() @IsNumber() @Min(0) @Max(100) defaultTvaRate?: number;
  @ApiPropertyOptional({ enum: PriceRounding }) @IsOptional() @IsEnum(PriceRounding) priceRounding?: PriceRounding;
  @ApiPropertyOptional() @IsOptional() @IsNumber() @Min(0) @Max(100) maxCounterDiscount?: number;
  @ApiPropertyOptional() @IsOptional() @IsBoolean() showPricesPublicly?: boolean;

  @ApiPropertyOptional() @IsOptional() @IsInt() @Min(0) lowStockDefault?: number;
  @ApiPropertyOptional() @IsOptional() @IsInt() @Min(1) @Max(730) expiryAlertDays?: number;
  @ApiPropertyOptional() @IsOptional() @IsInt() @Min(1) @Max(365) coverDays?: number;
  @ApiPropertyOptional() @IsOptional() @IsBoolean() allowNegativeStock?: boolean;
  @ApiPropertyOptional() @IsOptional() @IsInt() @Min(0) inventoryRecountThreshold?: number;

  @ApiPropertyOptional() @IsOptional() @IsBoolean() requireCashSessionForSale?: boolean;
  @ApiPropertyOptional() @IsOptional() @IsNumber() @Min(0) cashVarianceTolerance?: number;

  @ApiPropertyOptional() @IsOptional() @IsString() @MaxLength(1000) receiptHeader?: string;
  @ApiPropertyOptional() @IsOptional() @IsString() @MaxLength(1000) receiptFooter?: string;
  @ApiPropertyOptional({ enum: ReceiptPaper }) @IsOptional() @IsEnum(ReceiptPaper) receiptPaper?: ReceiptPaper;
  @ApiPropertyOptional() @IsOptional() @IsBoolean() autoPrintReceipt?: boolean;

  @ApiPropertyOptional() @IsOptional() @IsBoolean() acceptsRxRequests?: boolean;
  @ApiPropertyOptional() @IsOptional() @IsInt() @Min(10) @Max(1440) requestAutoExpireMinutes?: number;
  @ApiPropertyOptional() @IsOptional() @IsInt() @Min(1) @Max(240) reservationHoldHours?: number;
  @ApiPropertyOptional() @IsOptional() @IsBoolean() deliveryEnabled?: boolean;
  @ApiPropertyOptional() @IsOptional() @IsNumber() @Min(0) @Max(100) deliveryRadiusKm?: number;
  @ApiPropertyOptional() @IsOptional() @IsNumber() @Min(0) deliveryFee?: number;

  @ApiPropertyOptional() @IsOptional() @IsBoolean() chifaEnabled?: boolean;
  @ApiPropertyOptional() @IsOptional() @IsString() @MaxLength(50) chifaAgreementNumber?: string;
  @ApiPropertyOptional() @IsOptional() @IsBoolean() shpReimbursed?: boolean;
  @ApiPropertyOptional() @IsOptional() @IsNumber() @Min(0) defaultCreditLimit?: number;
  @ApiPropertyOptional() @IsOptional() @IsBoolean() showCreditToPatient?: boolean;
  @ApiPropertyOptional() @IsOptional() @IsBoolean() creditSmsReminders?: boolean;
  @ApiPropertyOptional() @IsOptional() @IsInt() @Min(7) @Max(365) creditSmsAfterDays?: number;
  @ApiPropertyOptional() @IsOptional() @IsInt() @Min(3) @Max(90) creditSmsEveryDays?: number;
}
