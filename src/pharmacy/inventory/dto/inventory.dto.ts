import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import { ArrayMaxSize, IsArray, IsEnum, IsIn, IsInt, IsOptional, IsString, IsUUID, Matches, Max, MaxLength, Min, ValidateNested } from 'class-validator';
import { FreezeMode, InventoryType } from '../entity/inventory.entity';

export class InventoryScopeDto {
  @ApiPropertyOptional({ type: [String] }) @IsOptional() @IsArray() @ArrayMaxSize(100) @IsString({ each: true }) @MaxLength(60, { each: true }) locations?: string[];
  @ApiPropertyOptional({ type: [String] }) @IsOptional() @IsArray() @ArrayMaxSize(50) @IsString({ each: true }) @MaxLength(40, { each: true }) families?: string[];
  @ApiPropertyOptional({ type: [String] }) @IsOptional() @IsArray() @ArrayMaxSize(2000) @IsUUID('all', { each: true }) productIds?: string[];
}

export class CreateInventoryDto {
  @ApiProperty({ enum: InventoryType }) @IsEnum(InventoryType) type: InventoryType;
  @ApiPropertyOptional({ type: InventoryScopeDto }) @IsOptional() @ValidateNested() @Type(() => InventoryScopeDto) scope?: InventoryScopeDto;
  @ApiPropertyOptional({ enum: FreezeMode }) @IsOptional() @IsEnum(FreezeMode) freezeMode?: FreezeMode;
  @ApiPropertyOptional() @IsOptional() @IsString() @MaxLength(255) label?: string;
}

export class CountDto {
  @ApiProperty() @IsUUID() productId: string;
  @ApiPropertyOptional({ description: 'Known lot; omit for a lot found on the shelf' }) @IsOptional() @IsUUID() lotId?: string;
  @ApiPropertyOptional() @IsOptional() @IsString() @MaxLength(100) batchNumber?: string;
  @ApiPropertyOptional() @IsOptional() @Matches(/^\d{4}-\d{2}-\d{2}$/) expiryDate?: string;
  @ApiProperty() @Type(() => Number) @IsInt() @Min(0) @Max(100000) countedQty: number;
  @ApiPropertyOptional() @IsOptional() @IsString() @MaxLength(200) note?: string;
}

export class InventoryLinesQueryDto {
  @ApiPropertyOptional({ enum: ['all', 'counted', 'uncounted', 'variance', 'recount'] }) @IsOptional() @IsIn(['all', 'counted', 'uncounted', 'variance', 'recount']) filter?: string;
  @ApiPropertyOptional() @IsOptional() @IsString() @MaxLength(100) q?: string;
  @ApiPropertyOptional() @IsOptional() @IsString() @MaxLength(60) location?: string;
  @ApiPropertyOptional() @IsOptional() @Type(() => Number) @IsInt() @Min(1) page?: number;
}

export class ValidateInventoryDto {
  @ApiProperty({ enum: ['KEEP', 'ZERO'], description: 'Uncounted lines: keep the software quantity, or set to 0' }) @IsIn(['KEEP', 'ZERO']) uncounted: 'KEEP' | 'ZERO';
}

export class InventoryExportDto {
  @ApiPropertyOptional({ enum: ['csv', 'xlsx', 'pdf'] }) @IsOptional() @IsIn(['csv', 'xlsx', 'pdf']) format?: 'csv' | 'xlsx' | 'pdf';
}
