import {
  IsDateString,
  IsEnum,
  IsInt,
  IsOptional,
  IsUUID,
  Min,
} from 'class-validator';
import { Type } from 'class-transformer';
import { prescription_status } from 'src/common/enum/all.enum';

export class FilterPrescriptionDto {
  @IsEnum(prescription_status)
  @IsOptional()
  status?: prescription_status;

  @IsUUID('4')
  @IsOptional()
  clinicId?: string;

  @IsUUID('4')
  @IsOptional()
  branchId?: string;

  @IsUUID('4')
  @IsOptional()
  doctorId?: string;

  @IsUUID('4')
  @IsOptional()
  visitId?: string;

  @IsDateString()
  @IsOptional()
  startDate?: string;

  @IsDateString()
  @IsOptional()
  endDate?: string;

  @Type(() => Number)
  @IsInt()
  @Min(1)
  @IsOptional()
  page?: number = 1;

  @Type(() => Number)
  @IsInt()
  @Min(1)
  @IsOptional()
  limit?: number = 20;
}
