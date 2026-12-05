import {
  IsNumber,
  IsOptional,
  IsString,
  Max,
  MaxLength,
  Min,
} from 'class-validator';
import { Type } from 'class-transformer';

export class SearchDto {
  @IsString()
  @IsOptional()
  @MaxLength(200)
  q?: string;

  @IsString()
  @IsOptional()
  @MaxLength(200)
  doctorName?: string;

  @IsString()
  @IsOptional()
  @MaxLength(200)
  clinicName?: string;

  /** Doctors of this specialty (catalog key or any alias). */
  @IsString()
  @IsOptional()
  @MaxLength(100)
  specialty?: string;

  @IsString()
  @IsOptional()
  @MaxLength(100)
  clinicType?: string;

  @IsString()
  @IsOptional()
  @MaxLength(100)
  wilaya?: string;

  @Type(() => Number)
  @IsNumber()
  @IsOptional()
  @Min(-90)
  @Max(90)
  latitude?: number;

  @Type(() => Number)
  @IsNumber()
  @IsOptional()
  @Min(-180)
  @Max(180)
  longitude?: number;

  @Type(() => Number)
  @IsNumber()
  @IsOptional()
  @Min(1)
  @Max(50)
  radiusKm?: number;

  @Type(() => Number)
  @IsNumber()
  @IsOptional()
  @Min(1)
  @Max(500)
  limit?: number;

  @Type(() => Number)
  @IsNumber()
  @IsOptional()
  @Min(1)
  page?: number;
}
