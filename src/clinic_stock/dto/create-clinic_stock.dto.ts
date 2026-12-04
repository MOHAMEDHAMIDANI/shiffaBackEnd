import { IsEnum, IsInt, IsNotEmpty, IsNumber, IsOptional, IsString, IsUUID, MaxLength, Min } from 'class-validator';
import { Transform } from 'class-transformer';
import { stock_status } from 'src/common/enum/all.enum';

export class CreateClinicStockDto {
  @IsUUID()
  @IsNotEmpty()
  clinicId: string;

  @IsUUID()
  @IsOptional()
  branchId?: string;

  @IsString()
  @IsNotEmpty()
  @MaxLength(255)
  itemName: string;

  @IsInt()
  @Min(0)
  @IsOptional()
  quantity?: number;

  @IsString()
  @IsNotEmpty()
  unit: string;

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

  @Transform(({ value }) =>
    value === '' || value === null ? null : Number(value),
  )
  @IsNumber({}, { message: 'unitCost must be a number' })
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
