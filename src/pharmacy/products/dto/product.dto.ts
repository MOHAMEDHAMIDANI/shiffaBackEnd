import { ApiProperty, ApiPropertyOptional, PartialType } from '@nestjs/swagger';
import { Transform, Type } from 'class-transformer';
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
  ValidateIf,
} from 'class-validator';
import { PriceMode, ProductFamily, ProductStatus, ProductStockStatus } from '../entity/pharmacy-product.entity';
import { LotStatus } from '../entity/pharmacy-lot.entity';

const toBool = ({ value }: { value: unknown }) =>
  value === true || value === 'true' || value === '1' ? true : value === false || value === 'false' || value === '0' ? false : undefined;

export class CreateProductDto {
  @ApiPropertyOptional({ description: 'National catalog medication (fills name, DCI, form…)' })
  @IsOptional()
  @IsUUID()
  medicationId?: string;

  @ApiPropertyOptional({ description: 'Required when medicationId is not given' })
  @ValidateIf((o) => !o.medicationId)
  @IsString()
  @MaxLength(255)
  name?: string;

  @ApiPropertyOptional() @IsOptional() @IsString() @MaxLength(255) dci?: string;
  @ApiPropertyOptional() @IsOptional() @IsString() @MaxLength(100) dosage?: string;
  @ApiPropertyOptional() @IsOptional() @IsString() @MaxLength(100) form?: string;
  @ApiPropertyOptional() @IsOptional() @IsString() @MaxLength(150) packaging?: string;
  @ApiPropertyOptional() @IsOptional() @IsString() @MaxLength(150) laboratory?: string;

  @ApiPropertyOptional({ enum: ProductFamily })
  @IsOptional()
  @IsEnum(ProductFamily)
  family?: ProductFamily;

  @ApiPropertyOptional({ type: [String], description: 'EAN-8/13 or GTIN-14' })
  @IsOptional()
  @IsArray()
  @ArrayMaxSize(10)
  @Matches(/^\d{8,14}$/, { each: true })
  barcodes?: string[];

  @ApiPropertyOptional() @IsOptional() @IsString() @MaxLength(50) internalCode?: string;
  @ApiPropertyOptional() @IsOptional() @IsString() @MaxLength(100) legacyCode?: string;

  // Pricing (requires PHARMACY_PRICING on update)
  @ApiPropertyOptional() @IsOptional() @IsNumber() @Min(0) purchasePriceHT?: number;
  @ApiPropertyOptional() @IsOptional() @IsNumber() @Min(0) ppa?: number;
  @ApiPropertyOptional() @IsOptional() @IsNumber() @Min(0) shp?: number;
  @ApiPropertyOptional() @IsOptional() @IsNumber() @Min(0) salePrice?: number;
  @ApiPropertyOptional({ enum: PriceMode }) @IsOptional() @IsEnum(PriceMode) priceMode?: PriceMode;
  @ApiPropertyOptional() @IsOptional() @IsNumber() @Min(0) @Max(500) marginRate?: number;
  @ApiPropertyOptional() @IsOptional() @IsNumber() @Min(0) @Max(100) tvaRate?: number;
  @ApiPropertyOptional() @IsOptional() @IsNumber() @Min(0) tarifReference?: number;
  @ApiPropertyOptional() @IsOptional() @IsBoolean() isChifa?: boolean;
  @ApiPropertyOptional() @IsOptional() @IsInt() @IsIn([0, 80, 100]) reimbursementRate?: number;

  // Regulation
  @ApiPropertyOptional() @IsOptional() @IsBoolean() requiresPrescription?: boolean;
  @ApiPropertyOptional() @IsOptional() @IsBoolean() isPsychotrope?: boolean;
  @ApiPropertyOptional() @IsOptional() @IsString() @MaxLength(30) psychotropeList?: string;

  // Thresholds / location
  @ApiPropertyOptional() @IsOptional() @IsInt() @Min(0) minStock?: number;
  @ApiPropertyOptional() @IsOptional() @IsInt() @Min(0) maxStock?: number;
  @ApiPropertyOptional() @IsOptional() @IsInt() @Min(0) reorderQty?: number;
  @ApiPropertyOptional() @IsOptional() @IsString() @MaxLength(50) shelfLocation?: string;
  @ApiPropertyOptional() @IsOptional() @IsUUID() defaultSupplierId?: string;
  @ApiPropertyOptional() @IsOptional() @IsUUID() branchId?: string;
}

export class UpdateProductDto extends PartialType(CreateProductDto) {
  @ApiPropertyOptional({ enum: ProductStatus })
  @IsOptional()
  @IsEnum(ProductStatus)
  status?: ProductStatus;
}

/** Fields whose change requires PHARMACY_PRICING. */
export const PRODUCT_PRICING_FIELDS = [
  'purchasePriceHT', 'ppa', 'shp', 'salePrice', 'priceMode', 'marginRate',
  'tvaRate', 'tarifReference', 'isChifa', 'reimbursementRate',
] as const;

export class CreateFromCatalogDto {
  @ApiProperty({ type: [String] })
  @IsArray()
  @ArrayMaxSize(200)
  @IsUUID('all', { each: true })
  medicationIds: string[];
}

export class ProductQueryDto {
  @ApiPropertyOptional({ description: 'Name, DCI, barcode, internal or legacy code' })
  @IsOptional() @IsString() @MaxLength(100)
  q?: string;

  @ApiPropertyOptional({ enum: ProductFamily }) @IsOptional() @IsEnum(ProductFamily) family?: ProductFamily;
  @ApiPropertyOptional({ enum: ProductStockStatus }) @IsOptional() @IsEnum(ProductStockStatus) stockStatus?: ProductStockStatus;
  @ApiPropertyOptional({ enum: ProductStatus }) @IsOptional() @IsEnum(ProductStatus) status?: ProductStatus;

  @ApiPropertyOptional({ description: 'Products with a lot expiring within N days' })
  @IsOptional() @Type(() => Number) @IsInt() @Min(0) @Max(730)
  expiringWithinDays?: number;

  @ApiPropertyOptional() @IsOptional() @Transform(toBool) @IsBoolean() belowMin?: boolean;
  @ApiPropertyOptional() @IsOptional() @Transform(toBool) @IsBoolean() isPsychotrope?: boolean;
  @ApiPropertyOptional() @IsOptional() @Transform(toBool) @IsBoolean() isChifa?: boolean;
  @ApiPropertyOptional() @IsOptional() @Transform(toBool) @IsBoolean() hasQuarantine?: boolean;
  @ApiPropertyOptional() @IsOptional() @IsUUID() branchId?: string;

  @ApiPropertyOptional({ default: 1 }) @IsOptional() @Type(() => Number) @IsInt() @Min(1) page?: number;
  @ApiPropertyOptional({ default: 25 }) @IsOptional() @Type(() => Number) @IsInt() @Min(1) @Max(200) limit?: number;

  @ApiPropertyOptional({ enum: ['name', 'totalQuantity', 'nearestExpiry', 'salePrice', 'value', 'updatedAt'] })
  @IsOptional() @IsIn(['name', 'totalQuantity', 'nearestExpiry', 'salePrice', 'value', 'updatedAt'])
  sort?: string;

  @ApiPropertyOptional({ enum: ['asc', 'desc'] }) @IsOptional() @IsIn(['asc', 'desc']) dir?: 'asc' | 'desc';

  @ApiPropertyOptional({ enum: ['csv', 'xlsx', 'pdf'] }) @IsOptional() @IsIn(['csv', 'xlsx', 'pdf']) format?: 'csv' | 'xlsx' | 'pdf';
}

export class UpdateLotDto {
  @ApiPropertyOptional({ enum: [LotStatus.ACTIVE, LotStatus.QUARANTINE, LotStatus.EXPIRED] })
  @IsOptional()
  @IsIn([LotStatus.ACTIVE, LotStatus.QUARANTINE, LotStatus.EXPIRED])
  status?: LotStatus;

  @ApiPropertyOptional() @IsOptional() @IsString() @MaxLength(100) batchNumber?: string;

  @ApiPropertyOptional({ example: '2027-01-31' })
  @IsOptional()
  @Matches(/^\d{4}-\d{2}-\d{2}$/)
  expiryDate?: string;

  @ApiPropertyOptional() @IsOptional() @IsNumber() @Min(0) ppaOnBox?: number;

  @ApiProperty({ description: 'Why the lot is corrected (audited)' })
  @IsString()
  @MaxLength(255)
  reason: string;
}

export class SearchQueryDto {
  @ApiProperty() @IsString() @MaxLength(100) q: string;
  @ApiPropertyOptional({ default: 20 }) @IsOptional() @Type(() => Number) @IsInt() @Min(1) @Max(50) limit?: number;
}

export class LinkBarcodeDto {
  @ApiProperty({ description: 'Scanned barcode (EAN-8/13, UPC-A, GTIN-14)' })
  @IsString()
  @Matches(/^\d{8,14}$/, { message: 'A barcode has 8 to 14 digits' })
  code: string;
}

export class LookupQueryDto {
  @ApiProperty({ description: 'Barcode (EAN/GTIN), internal or legacy code' })
  @IsString()
  @MaxLength(100)
  code: string;

  @ApiPropertyOptional() @IsOptional() @IsString() @MaxLength(100) batch?: string;
  @ApiPropertyOptional() @IsOptional() @Matches(/^\d{4}-\d{2}-\d{2}$/) expiry?: string;
}
