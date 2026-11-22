import { IsEnum, IsInt, IsOptional, IsString, IsUUID, Matches, Max, MaxLength, Min } from 'class-validator';
import { closure_reason } from '../entity/facility_closure.entity';

const DATE = /^\d{4}-\d{2}-\d{2}$/;

export class ClosureRangeDto {
  @IsUUID()
  clinicId: string;

  /** one branch only (default: the whole facility) */
  @IsOptional()
  @IsUUID()
  branchId?: string;

  /** one hospital service only */
  @IsOptional()
  @IsUUID()
  serviceId?: string;

  @Matches(DATE)
  startDate: string;

  @Matches(DATE)
  endDate: string;
}

export class CreateFacilityClosureDto extends ClosureRangeDto {
  @IsOptional()
  @IsEnum(closure_reason)
  reason?: closure_reason;

  @IsOptional()
  @IsString()
  @MaxLength(300)
  note?: string;
}

export class NationalHolidaysDto {
  @IsUUID()
  clinicId: string;

  @IsInt()
  @Min(2024)
  @Max(2100)
  year: number;
}
