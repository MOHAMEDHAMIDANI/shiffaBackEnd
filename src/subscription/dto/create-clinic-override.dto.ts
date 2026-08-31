import {
  IsUUID,
  IsInt,
  IsOptional,
  IsNumber,
  IsObject,
  IsString,
  Min,
} from 'class-validator';
import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';

export class CreateClinicOverrideDto {
  @ApiProperty({ example: '00000000-0000-0000-0000-000000000001' })
  @IsUUID()
  clinicId: string;

  @ApiProperty({ example: '00000000-0000-0000-0000-000000000002' })
  @IsUUID()
  planId: string;

  @ApiPropertyOptional({
    example: 25,
    description: 'Override max doctors (null = use base plan)',
  })
  @IsOptional()
  @IsInt()
  @Min(0)
  maxDoctors?: number;

  @ApiPropertyOptional({
    example: 10,
    description: 'Override max branches (null = use base plan)',
  })
  @IsOptional()
  @IsInt()
  @Min(0)
  maxBranches?: number;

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

  @ApiPropertyOptional({
    example: { inpatient: true, analytics: true },
    description: 'Feature overrides merged on top of base plan',
  })
  @IsOptional()
  @IsObject()
  features?: Record<string, boolean>;

  @ApiPropertyOptional({
    example: 39.99,
    description: 'Custom yearly price for this clinic',
  })
  @IsOptional()
  @IsNumber()
  @Min(0)
  yearlyPriceDZD?: number;

  @ApiPropertyOptional({ example: 'Special pricing for early adopter' })
  @IsOptional()
  @IsString()
  notes?: string;
}
