import {
  IsString,
  IsNotEmpty,
  IsEnum,
  IsInt,
  IsBoolean,
  IsOptional,
  IsNumber,
  IsObject,
  Min,
  MaxLength,
} from 'class-validator';
import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { SubscriptionPlanTier } from 'src/common/enum/all.enum';

export class CreatePlanDto {
  @ApiProperty({ example: 'Premium Hospital' })
  @IsString()
  @IsNotEmpty()
  @MaxLength(100)
  name: string;

  @ApiProperty({
    enum: SubscriptionPlanTier,
    example: SubscriptionPlanTier.CLINIC,
  })
  @IsEnum(SubscriptionPlanTier)
  tier: SubscriptionPlanTier;

  @ApiProperty({ example: 10 })
  @IsInt()
  @Min(0)
  maxDoctors: number;

  @ApiProperty({ example: 3 })
  @IsInt()
  @Min(0)
  maxBranches: number;

  @ApiPropertyOptional({ example: 1 })
  @IsOptional()
  @IsInt()
  @Min(0)
  maxPharmacies?: number;

  @ApiPropertyOptional({ example: 1 })
  @IsOptional()
  @IsInt()
  @Min(0)
  maxLaboratories?: number;

  @ApiPropertyOptional({ example: 1 })
  @IsOptional()
  @IsInt()
  @Min(0)
  maxRadiologies?: number;

  @ApiProperty({
    example: { billing: true, visit: true, inpatient: true, analytics: true },
  })
  @IsObject()
  features: Record<string, boolean>;

  @ApiProperty({ example: 49.99 })
  @IsNumber()
  @Min(0)
  yearlyPriceDZD: number;

  @ApiPropertyOptional({ example: true })
  @IsOptional()
  @IsBoolean()
  isActive?: boolean;
}
