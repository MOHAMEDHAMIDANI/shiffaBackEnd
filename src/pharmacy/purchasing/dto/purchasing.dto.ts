import { ApiProperty, ApiPropertyOptional, PartialType } from '@nestjs/swagger';
import { Transform, Type } from 'class-transformer';
import {
  ArrayMaxSize,
  ArrayMinSize,
  IsArray,
  IsBoolean,
  IsEmail,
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
  ValidateNested,
} from 'class-validator';
import { SupplierPaymentMethod, SupplierType } from '../entity/supplier.entity';
import { PurchaseOrderStatus } from '../entity/purchase-order.entity';
import { GoodsReceiptStatus } from '../entity/goods-receipt.entity';
import { SupplierReturnReason, SupplierReturnStatus } from '../entity/supplier-return.entity';

const DATE = /^\d{4}-\d{2}-\d{2}$/;
const toBool = ({ value }: { value: unknown }) =>
  value === true || value === 'true' ? true : value === false || value === 'false' ? false : undefined;

// ── Suppliers ──────────────────────────────────────────────────────────────

export class CreateSupplierDto {
  @ApiProperty() @IsString() @MaxLength(200) name: string;
  @ApiPropertyOptional({ enum: SupplierType }) @IsOptional() @IsEnum(SupplierType) type?: SupplierType;
  @ApiPropertyOptional() @IsOptional() @IsString() @MaxLength(150) contactName?: string;
  @ApiPropertyOptional() @IsOptional() @IsString() @MaxLength(30) phone?: string;
  @ApiPropertyOptional() @IsOptional() @IsString() @MaxLength(30) phone2?: string;
  @ApiPropertyOptional() @IsOptional() @IsEmail() @MaxLength(150) email?: string;
  @ApiPropertyOptional() @IsOptional() @IsString() @MaxLength(255) address?: string;
  @ApiPropertyOptional() @IsOptional() @IsString() @MaxLength(100) wilaya?: string;
  @ApiPropertyOptional() @IsOptional() @IsString() @MaxLength(100) commune?: string;
  @ApiPropertyOptional() @IsOptional() @IsString() @MaxLength(30) nif?: string;
  @ApiPropertyOptional() @IsOptional() @IsString() @MaxLength(30) rc?: string;
  @ApiPropertyOptional() @IsOptional() @IsString() @MaxLength(30) nis?: string;
  @ApiPropertyOptional() @IsOptional() @IsString() @MaxLength(30) art?: string;
  @ApiPropertyOptional() @IsOptional() @IsString() @MaxLength(40) rib?: string;
  @ApiPropertyOptional() @IsOptional() @IsInt() @Min(0) @Max(365) paymentTermsDays?: number;
  @ApiPropertyOptional() @IsOptional() @IsNumber() @Min(0) creditLimit?: number;
  @ApiPropertyOptional() @IsOptional() @IsString() @MaxLength(2000) notes?: string;
  @ApiPropertyOptional() @IsOptional() @IsString() @MaxLength(100) legacyCode?: string;
}

export class UpdateSupplierDto extends PartialType(CreateSupplierDto) {
  @ApiPropertyOptional() @IsOptional() @IsBoolean() isActive?: boolean;
}

export class SupplierQueryDto {
  @ApiPropertyOptional() @IsOptional() @IsString() @MaxLength(100) q?: string;
  @ApiPropertyOptional() @IsOptional() @Transform(toBool) @IsBoolean() active?: boolean;
  @ApiPropertyOptional() @IsOptional() @Transform(toBool) @IsBoolean() withBalance?: boolean;
  @ApiPropertyOptional({ enum: ['csv', 'xlsx', 'pdf'] }) @IsOptional() @IsIn(['csv', 'xlsx', 'pdf']) format?: 'csv' | 'xlsx' | 'pdf';
}

export class SupplierPaymentDto {
  @ApiProperty() @IsNumber() @Min(0.01) amount: number;
  @ApiProperty({ enum: SupplierPaymentMethod }) @IsEnum(SupplierPaymentMethod) method: SupplierPaymentMethod;
  @ApiPropertyOptional() @IsOptional() @IsString() @MaxLength(100) reference?: string;
  @ApiPropertyOptional() @IsOptional() @Matches(DATE) date?: string;
  @ApiPropertyOptional() @IsOptional() @IsString() @MaxLength(255) note?: string;
}

// ── Purchase orders ───────────────────────────────────────────────────────

export class PurchaseOrderItemDto {
  @ApiProperty() @IsUUID() productId: string;
  @ApiProperty() @IsInt() @Min(1) @Max(100000) qtyOrdered: number;
  @ApiPropertyOptional() @IsOptional() @IsNumber() @Min(0) unitPriceHT?: number;
  @ApiPropertyOptional() @IsOptional() @IsNumber() @Min(0) @Max(100) tvaRate?: number;
  @ApiPropertyOptional() @IsOptional() @IsNumber() @Min(0) @Max(100) discountRate?: number;
}

export class SavePurchaseOrderDto {
  @ApiProperty() @IsUUID() supplierId: string;
  @ApiPropertyOptional() @IsOptional() @IsUUID() branchId?: string;
  @ApiPropertyOptional() @IsOptional() @Matches(DATE) orderDate?: string;
  @ApiPropertyOptional() @IsOptional() @Matches(DATE) expectedDate?: string;
  @ApiPropertyOptional() @IsOptional() @IsString() @MaxLength(2000) notes?: string;

  @ApiProperty({ type: [PurchaseOrderItemDto] })
  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(500)
  @ValidateNested({ each: true })
  @Type(() => PurchaseOrderItemDto)
  items: PurchaseOrderItemDto[];
}

export class SendPurchaseOrderDto {
  @ApiPropertyOptional({ enum: ['PRINT', 'EMAIL', 'WHATSAPP', 'PHONE'] })
  @IsOptional()
  @IsIn(['PRINT', 'EMAIL', 'WHATSAPP', 'PHONE'])
  via?: string;
}

export class PurchaseOrderQueryDto {
  @ApiPropertyOptional({ enum: PurchaseOrderStatus }) @IsOptional() @IsEnum(PurchaseOrderStatus) status?: PurchaseOrderStatus;
  @ApiPropertyOptional() @IsOptional() @IsUUID() supplierId?: string;
  @ApiPropertyOptional() @IsOptional() @IsString() @MaxLength(50) q?: string;
  @ApiPropertyOptional() @IsOptional() @Type(() => Number) @IsInt() @Min(1) page?: number;
  @ApiPropertyOptional() @IsOptional() @Type(() => Number) @IsInt() @Min(1) @Max(100) limit?: number;
  @ApiPropertyOptional({ enum: ['csv', 'xlsx', 'pdf'] }) @IsOptional() @IsIn(['csv', 'xlsx', 'pdf']) format?: 'csv' | 'xlsx' | 'pdf';
}

export class SuggestionQueryDto {
  @ApiPropertyOptional() @IsOptional() @IsUUID() supplierId?: string;
}

// ── Goods receipts ────────────────────────────────────────────────────────

export class GoodsReceiptItemDto {
  @ApiProperty() @IsUUID() productId: string;
  @ApiPropertyOptional() @IsOptional() @IsUUID() purchaseOrderItemId?: string;
  @ApiPropertyOptional() @IsOptional() @IsString() @MaxLength(100) batchNumber?: string;
  @ApiPropertyOptional() @IsOptional() @Matches(DATE) expiryDate?: string;
  @ApiProperty() @IsInt() @Min(0) @Max(100000) qtyReceived: number;
  @ApiPropertyOptional({ description: 'Unités gratuites' }) @IsOptional() @IsInt() @Min(0) @Max(100000) qtyFree?: number;
  @ApiPropertyOptional() @IsOptional() @IsNumber() @Min(0) unitPriceHT?: number;
  @ApiPropertyOptional() @IsOptional() @IsNumber() @Min(0) @Max(100) tvaRate?: number;
  @ApiPropertyOptional() @IsOptional() @IsNumber() @Min(0) @Max(100) discountRate?: number;
  @ApiPropertyOptional() @IsOptional() @IsNumber() @Min(0) ppaOnBox?: number;
  @ApiPropertyOptional() @IsOptional() @IsNumber() @Min(0) shp?: number;
  @ApiPropertyOptional({ default: true }) @IsOptional() @IsBoolean() updateProductPrice?: boolean;
}

export class SaveGoodsReceiptDto {
  @ApiProperty() @IsUUID() supplierId: string;
  @ApiPropertyOptional() @IsOptional() @IsUUID() purchaseOrderId?: string;
  @ApiPropertyOptional() @IsOptional() @IsUUID() branchId?: string;
  @ApiPropertyOptional() @IsOptional() @Matches(DATE) receiptDate?: string;
  @ApiPropertyOptional() @IsOptional() @IsString() @MaxLength(60) supplierInvoiceNumber?: string;
  @ApiPropertyOptional() @IsOptional() @Matches(DATE) supplierInvoiceDate?: string;
  @ApiPropertyOptional() @IsOptional() @IsString() @MaxLength(60) deliveryNoteNumber?: string;
  @ApiPropertyOptional() @IsOptional() @IsString() @MaxLength(2000) notes?: string;

  @ApiProperty({ type: [GoodsReceiptItemDto] })
  @IsArray()
  @ArrayMaxSize(500)
  @ValidateNested({ each: true })
  @Type(() => GoodsReceiptItemDto)
  items: GoodsReceiptItemDto[];
}

export class GoodsReceiptQueryDto {
  @ApiPropertyOptional({ enum: GoodsReceiptStatus }) @IsOptional() @IsEnum(GoodsReceiptStatus) status?: GoodsReceiptStatus;
  @ApiPropertyOptional() @IsOptional() @IsUUID() supplierId?: string;
  @ApiPropertyOptional() @IsOptional() @IsUUID() purchaseOrderId?: string;
  @ApiPropertyOptional() @IsOptional() @IsString() @MaxLength(50) q?: string;
  @ApiPropertyOptional() @IsOptional() @Type(() => Number) @IsInt() @Min(1) page?: number;
  @ApiPropertyOptional() @IsOptional() @Type(() => Number) @IsInt() @Min(1) @Max(100) limit?: number;
  @ApiPropertyOptional({ enum: ['csv', 'xlsx', 'pdf'] }) @IsOptional() @IsIn(['csv', 'xlsx', 'pdf']) format?: 'csv' | 'xlsx' | 'pdf';
}

// ── Supplier returns ──────────────────────────────────────────────────────

export class SupplierReturnItemDto {
  @ApiProperty() @IsUUID() lotId: string;
  @ApiProperty() @IsInt() @Min(1) @Max(100000) qty: number;
}

export class SaveSupplierReturnDto {
  @ApiProperty() @IsUUID() supplierId: string;
  @ApiProperty({ enum: SupplierReturnReason }) @IsEnum(SupplierReturnReason) reason: SupplierReturnReason;
  @ApiPropertyOptional() @IsOptional() @IsString() @MaxLength(60) creditNoteNumber?: string;
  @ApiPropertyOptional() @IsOptional() @IsString() @MaxLength(2000) notes?: string;

  @ApiProperty({ type: [SupplierReturnItemDto] })
  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(500)
  @ValidateNested({ each: true })
  @Type(() => SupplierReturnItemDto)
  items: SupplierReturnItemDto[];
}

export class SupplierReturnQueryDto {
  @ApiPropertyOptional({ enum: SupplierReturnStatus }) @IsOptional() @IsEnum(SupplierReturnStatus) status?: SupplierReturnStatus;
  @ApiPropertyOptional() @IsOptional() @IsUUID() supplierId?: string;
  @ApiPropertyOptional() @IsOptional() @Type(() => Number) @IsInt() @Min(1) page?: number;
  @ApiPropertyOptional() @IsOptional() @Type(() => Number) @IsInt() @Min(1) @Max(100) limit?: number;
}
