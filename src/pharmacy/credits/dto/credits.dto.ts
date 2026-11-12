import { ApiProperty, ApiPropertyOptional, PartialType } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import { IsBoolean, IsEnum, IsIn, IsInt, IsNumber, IsOptional, IsString, IsUUID, Max, MaxLength, Min, MinLength, NotEquals } from 'class-validator';
import { CustomerAccountStatus } from '../entity/credit.entity';

export class CreateAccountDto {
  @ApiPropertyOptional({ description: 'Link to a Shiffa patient' }) @IsOptional() @IsUUID() patientId?: string;
  @ApiProperty() @IsString() @MinLength(2) @MaxLength(150) name: string;
  @ApiPropertyOptional() @IsOptional() @IsString() @MaxLength(30) phone?: string;
  @ApiPropertyOptional() @IsOptional() @IsString() @MaxLength(255) address?: string;
  @ApiPropertyOptional() @IsOptional() @IsString() @MaxLength(40) nationalId?: string;
  @ApiPropertyOptional({ description: 'Defaults to the pharmacy setting' }) @IsOptional() @Type(() => Number) @IsNumber() @Min(1) creditLimit?: number;
  @ApiPropertyOptional() @IsOptional() @IsString() @MaxLength(500) notes?: string;
  @ApiPropertyOptional({ description: 'Debt carried over from the previous software' }) @IsOptional() @Type(() => Number) @IsNumber() @Min(0) openingBalance?: number;
}

export class UpdateAccountDto extends PartialType(CreateAccountDto) {
  @ApiPropertyOptional({ enum: CustomerAccountStatus }) @IsOptional() @IsEnum(CustomerAccountStatus) status?: CustomerAccountStatus;
}

export class AccountQueryDto {
  @ApiPropertyOptional() @IsOptional() @IsString() @MaxLength(100) q?: string;
  @ApiPropertyOptional({ enum: ['all', 'debtors', 'over_limit', 'blocked'] }) @IsOptional() @IsIn(['all', 'debtors', 'over_limit', 'blocked']) filter?: string;
  @ApiPropertyOptional() @IsOptional() @Type(() => Number) @IsInt() @Min(1) page?: number;
  @ApiPropertyOptional({ enum: ['csv', 'xlsx', 'pdf'] }) @IsOptional() @IsIn(['csv', 'xlsx', 'pdf']) format?: 'csv' | 'xlsx' | 'pdf';
}

export class CreditPaymentDto {
  @ApiProperty() @Type(() => Number) @IsNumber() @Min(0.01) amount: number;
  @ApiProperty({ enum: ['CASH', 'CARD', 'CHEQUE'] }) @IsIn(['CASH', 'CARD', 'CHEQUE']) method: 'CASH' | 'CARD' | 'CHEQUE';
  @ApiPropertyOptional() @IsOptional() @IsString() @MaxLength(100) reference?: string;
}

export class CreditAdjustDto {
  @ApiProperty({ description: '+ the customer owes more / − owes less' }) @Type(() => Number) @IsNumber() @NotEquals(0) amount: number;
  @ApiProperty() @IsString() @MinLength(3) @MaxLength(255) reason: string;
  @ApiPropertyOptional({ description: 'Write the remaining debt off (loss)' }) @IsOptional() @IsBoolean() writeOff?: boolean;
}

export class LedgerQueryDto {
  @ApiPropertyOptional() @IsOptional() @Type(() => Number) @IsInt() @Min(1) @Max(1000) page?: number;
}
