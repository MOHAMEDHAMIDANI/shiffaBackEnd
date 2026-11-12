import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import {
  ArrayMaxSize,
  ArrayMinSize,
  IsArray,
  IsBoolean,
  IsDateString,
  IsEnum,
  IsIn,
  IsNumber,
  IsOptional,
  IsString,
  IsUUID,
  Matches,
  Max,
  MaxLength,
  Min,
  ValidateNested,
  IsInt,
} from 'class-validator';
import { FulfillmentMode, RxRejectionReason, RxRequestStatus } from '../entity/rx-journey.entity';

export class LocationDto {
  @ApiPropertyOptional() @IsOptional() @Type(() => Number) @IsNumber() @Min(-90) @Max(90) lat?: number;
  @ApiPropertyOptional() @IsOptional() @Type(() => Number) @IsNumber() @Min(-180) @Max(180) lng?: number;
}

export class RxMatchDto extends LocationDto {
  @ApiProperty() @IsUUID() prescriptionId: string;
  @ApiPropertyOptional({ default: 15 }) @IsOptional() @Type(() => Number) @IsNumber() @Min(1) @Max(50) radiusKm?: number;
  @ApiPropertyOptional({ enum: ['nearest', 'favourites'] }) @IsOptional() @IsIn(['nearest', 'favourites']) tab?: 'nearest' | 'favourites';
  @ApiPropertyOptional({ enum: FulfillmentMode }) @IsOptional() @IsEnum(FulfillmentMode) mode?: FulfillmentMode;
}

export class RxSelectionDto {
  @ApiProperty() @IsUUID() pharmacyId: string;
  /** Branch picked in the search results (else the branch nearest to the patient) */
  @ApiPropertyOptional() @IsOptional() @IsUUID() branchId?: string;
  @ApiProperty({ type: [String] }) @IsArray() @ArrayMinSize(1) @ArrayMaxSize(50) @IsUUID('all', { each: true }) itemIds: string[];
}

export class CreateRxRequestDto extends LocationDto {
  @ApiProperty() @IsUUID() prescriptionId: string;

  @ApiProperty({ type: [RxSelectionDto], description: '1 pharmacy, or 2 for a split' })
  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(2)
  @ValidateNested({ each: true })
  @Type(() => RxSelectionDto)
  selections: RxSelectionDto[];

  @ApiProperty({ enum: FulfillmentMode }) @IsEnum(FulfillmentMode) fulfillmentMode: FulfillmentMode;
  @ApiPropertyOptional() @IsOptional() @IsUUID() addressId?: string;
  @ApiPropertyOptional() @IsOptional() @IsString() @MaxLength(500) note?: string;
}

export class AddressDto {
  @ApiProperty() @IsString() @MaxLength(50) label: string;
  @ApiProperty() @IsString() @MaxLength(255) addressLine: string;
  @ApiPropertyOptional() @IsOptional() @IsString() @MaxLength(100) wilaya?: string;
  @ApiPropertyOptional() @IsOptional() @IsString() @MaxLength(100) commune?: string;
  @ApiPropertyOptional() @IsOptional() @Type(() => Number) @IsNumber() @Min(-90) @Max(90) lat?: number;
  @ApiPropertyOptional() @IsOptional() @Type(() => Number) @IsNumber() @Min(-180) @Max(180) lng?: number;
  @ApiPropertyOptional() @IsOptional() @IsString() @MaxLength(30) phone?: string;
  @ApiPropertyOptional() @IsOptional() @IsString() @MaxLength(255) instructions?: string;
  @ApiPropertyOptional() @IsOptional() @IsBoolean() isDefault?: boolean;
}

export class UpdateAddressDto {
  @ApiPropertyOptional() @IsOptional() @IsString() @MaxLength(50) label?: string;
  @ApiPropertyOptional() @IsOptional() @IsString() @MaxLength(255) addressLine?: string;
  @ApiPropertyOptional() @IsOptional() @IsString() @MaxLength(100) wilaya?: string;
  @ApiPropertyOptional() @IsOptional() @IsString() @MaxLength(100) commune?: string;
  @ApiPropertyOptional() @IsOptional() @Type(() => Number) @IsNumber() @Min(-90) @Max(90) lat?: number;
  @ApiPropertyOptional() @IsOptional() @Type(() => Number) @IsNumber() @Min(-180) @Max(180) lng?: number;
  @ApiPropertyOptional() @IsOptional() @IsString() @MaxLength(30) phone?: string;
  @ApiPropertyOptional() @IsOptional() @IsString() @MaxLength(255) instructions?: string;
  @ApiPropertyOptional() @IsOptional() @IsBoolean() isDefault?: boolean;
}

// ── Pharmacy side ─────────────────────────────────────────────────────────

export class RxRequestListQueryDto {
  @ApiPropertyOptional({ description: 'Comma-separated statuses' }) @IsOptional() @IsString() @MaxLength(200) status?: string;
  @ApiPropertyOptional() @IsOptional() @Type(() => Number) @IsInt() @Min(1) page?: number;
}

export class AcceptLineDto {
  @ApiProperty() @IsUUID() itemId: string;
  @ApiProperty() @IsUUID() productId: string;
  @ApiProperty() @Type(() => Number) @IsInt() @Min(1) @Max(1000) qty: number;
}

export class AcceptRxRequestDto {
  @ApiProperty({ type: [AcceptLineDto] })
  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(50)
  @ValidateNested({ each: true })
  @Type(() => AcceptLineDto)
  lines: AcceptLineDto[];

  @ApiPropertyOptional({ description: 'Defaults to sale price × qty' }) @IsOptional() @Type(() => Number) @IsNumber() @Min(0) quotedTotal?: number;
  @ApiPropertyOptional() @IsOptional() @IsDateString() estimatedReadyAt?: string;
  @ApiPropertyOptional() @IsOptional() @IsString() @MaxLength(500) note?: string;
}

export class RejectRxRequestDto {
  @ApiProperty({ enum: RxRejectionReason }) @IsEnum(RxRejectionReason) reason: RxRejectionReason;
  @ApiPropertyOptional() @IsOptional() @IsString() @MaxLength(255) text?: string;
}

export class RxRequestStatusDto {
  @ApiProperty({ enum: [RxRequestStatus.PREPARING, RxRequestStatus.READY, RxRequestStatus.PICKED_UP] })
  @IsIn([RxRequestStatus.PREPARING, RxRequestStatus.READY, RxRequestStatus.PICKED_UP])
  status: RxRequestStatus;

  @ApiPropertyOptional() @IsOptional() @IsString() @MaxLength(500) note?: string;
}

export class PickupCodeDto {
  @ApiProperty() @IsString() @Matches(/^\d{6}$/) code: string;
}
