import { IsArray, IsIn, IsNumber, IsOptional, IsString } from 'class-validator';

/** Ranges are checked by LeaveBalanceService.updatePolicy. */
export class UpdateLeavePolicyDto {
  @IsOptional() @IsNumber() annualDays?: number;
  @IsOptional() @IsIn(['MONTHLY', 'YEARLY']) accrual?: 'MONTHLY' | 'YEARLY';
  @IsOptional() @IsNumber() maxBalance?: number;
  @IsOptional() @IsArray() @IsString({ each: true }) consumingTypes?: string[];
  @IsOptional() @IsNumber() advanceDays?: number;
}
