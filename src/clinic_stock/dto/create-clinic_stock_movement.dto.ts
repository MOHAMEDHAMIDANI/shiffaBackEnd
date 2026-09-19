import {
  IsEnum,
  IsInt,
  IsNotEmpty,
  IsOptional,
  IsString,
  Min,
} from 'class-validator';
import { stock_item_type, stock_movement_type } from 'src/common/enum/all.enum';

export class CreateClinicStockMovementDto {
  @IsOptional()
  @IsString()
  clinicId?: string;

  @IsOptional()
  @IsString()
  branchId?: string;

  @IsNotEmpty()
  @IsString()
  itemId: string;

  @IsNotEmpty()
  @IsEnum(stock_item_type)
  itemType: stock_item_type | string;

  @IsNotEmpty()
  @IsEnum(stock_movement_type)
  type: stock_movement_type | string;

  @IsInt()
  @Min(1)
  quantity: number;

  @IsOptional()
  @IsString()
  userId?: string;

  @IsOptional()
  @IsString()
  recipientUserId?: string | null;

  @IsOptional()
  @IsString()
  reason?: string;

  @IsOptional()
  @IsString()
  notes?: string;

  @IsOptional()
  needsReturn?: boolean;

  @IsOptional()
  @IsString()
  parentMovementId?: string;
}
