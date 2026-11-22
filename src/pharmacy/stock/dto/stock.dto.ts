import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import {
  IsDateString,
  IsIn,
  IsInt,
  IsOptional,
  IsString,
  IsUUID,
  MaxLength,
  Min,
  Max,
} from 'class-validator';
import { MovementSourceType, MovementType } from '../entity/pharmacy-stock-movement.entity';

export const MANUAL_ADJUSTMENT_TYPES = [
  MovementType.ADJUSTMENT_IN,
  MovementType.ADJUSTMENT_OUT,
  MovementType.BREAKAGE,
  MovementType.WRITE_OFF_EXPIRED,
] as const;

export class StockAdjustmentDto {
  @ApiProperty() @IsUUID() lotId: string;

  @ApiProperty({ enum: MANUAL_ADJUSTMENT_TYPES })
  @IsIn(MANUAL_ADJUSTMENT_TYPES as unknown as string[])
  type: (typeof MANUAL_ADJUSTMENT_TYPES)[number];

  @ApiProperty({ description: 'Always positive; direction comes from the type' })
  @IsInt()
  @Min(1)
  @Max(100000)
  qty: number;

  @ApiProperty() @IsString() @MaxLength(255) reason: string;
}

export class StockTransferDto {
  @ApiProperty() @IsUUID() lotId: string;
  @ApiProperty() @IsUUID() toBranchId: string;
  @ApiProperty() @IsInt() @Min(1) @Max(100000) qty: number;
  @ApiPropertyOptional() @IsOptional() @IsString() @MaxLength(255) reason?: string;
}

export class MovementQueryDto {
  @ApiPropertyOptional() @IsOptional() @IsUUID() productId?: string;
  @ApiPropertyOptional() @IsOptional() @IsUUID() lotId?: string;
  @ApiPropertyOptional({ enum: MovementType }) @IsOptional() @IsIn(Object.values(MovementType)) type?: MovementType;
  @ApiPropertyOptional({ enum: MovementSourceType }) @IsOptional() @IsIn(Object.values(MovementSourceType)) sourceType?: MovementSourceType;
  @ApiPropertyOptional() @IsOptional() @IsUUID() userId?: string;
  @ApiPropertyOptional() @IsOptional() @IsDateString() from?: string;
  @ApiPropertyOptional() @IsOptional() @IsDateString() to?: string;
  @ApiPropertyOptional({ default: 1 }) @IsOptional() @Type(() => Number) @IsInt() @Min(1) page?: number;
  @ApiPropertyOptional({ default: 50 }) @IsOptional() @Type(() => Number) @IsInt() @Min(1) @Max(200) limit?: number;
  @ApiPropertyOptional({ enum: ['csv', 'xlsx', 'pdf'] }) @IsOptional() @IsIn(['csv', 'xlsx', 'pdf']) format?: 'csv' | 'xlsx' | 'pdf';
}

/**
 * Stock already on the shelves (or found later), entered without a supplier
 * order: creates a lot with its batch / expiry and books an OPENING_BALANCE.
 */
export class StockAddDto {
  @ApiProperty() @IsUUID() productId: string;

  @ApiProperty({ minimum: 1 }) @Type(() => Number) @IsInt() @Min(1) @Max(1_000_000) qty: number;

  @ApiPropertyOptional() @IsOptional() @IsString() @MaxLength(60) batchNumber?: string;

  @ApiPropertyOptional({ description: 'YYYY-MM-DD' }) @IsOptional() @IsDateString() expiryDate?: string;

  @ApiPropertyOptional({ description: 'Unit purchase price (defaults to the product cost)' })
  @IsOptional() @Type(() => Number) @Min(0) @Max(10_000_000) purchasePrice?: number;

  @ApiPropertyOptional({ description: 'Price printed on the box (PPA)' })
  @IsOptional() @Type(() => Number) @Min(0) @Max(10_000_000) ppaOnBox?: number;

  @ApiPropertyOptional() @IsOptional() @IsString() @MaxLength(300) reason?: string;
}
