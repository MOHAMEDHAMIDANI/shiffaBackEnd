import { IsDateString, IsEnum, IsInt, IsNotEmpty, IsNumber, IsOptional, IsString, IsUUID, MaxLength, Min } from 'class-validator';
import { stock_status } from 'src/common/enum/all.enum';

export class CreateClinicMedicationStockDto {
  @IsUUID()
  @IsNotEmpty()
  clinicId: string;

  @IsUUID()
  @IsOptional()
  branchId?: string;

  @IsUUID()
  @IsOptional()
  medicationId?: string;

  @IsString()
  @IsOptional()
  @MaxLength(255)
  customMedicationName?: string;

  @IsString()
  @IsOptional()
  @MaxLength(50)
  dosage?: string;

  @IsInt()
  @Min(0)
  @IsOptional()
  quantity?: number;

  @IsString()
  @IsNotEmpty()
  unit: string;

  @IsDateString()
  @IsOptional()
  expiryDate?: Date | string;

  @IsUUID()
  @IsOptional()
  categoryId?: string;

  @IsInt()
  @Min(0)
  @IsOptional()
  threshold?: number;

  @IsEnum(stock_status)
  @IsOptional()
  status?: stock_status;

  @IsString()
  @IsOptional()
  @MaxLength(100)
  batchNumber?: string;

  @IsDateString()
  @IsOptional()
  purchaseDate?: Date | string;

  @IsString()
  @IsOptional()
  @MaxLength(200)
  supplier?: string;

  @IsNumber()
  @IsOptional()
  unitCost?: number;

  /** Stock location (empty = main store) */
  @IsOptional()
  @IsUUID()
  locationId?: string | null;

  /** Quantity to order when under the threshold */
  @IsOptional()
  @IsInt()
  @Min(0)
  reorderQty?: number | null;
}
