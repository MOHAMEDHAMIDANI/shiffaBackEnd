import { Transform, Type } from 'class-transformer';
import { IsBoolean, IsIn, IsNumber, IsOptional, IsString, Max, MaxLength, Min } from 'class-validator';
import { DIRECTORY_TYPES, DirectoryType } from './directory.match';

const toBool = ({ value }: { value: unknown }) => value === true || value === '1' || value === 'true';

export class DirectorySearchDto {
  @IsOptional() @IsString() @MaxLength(120) q?: string;
  /** Catalog key or any name of the specialty */
  @IsOptional() @IsString() @MaxLength(100) specialty?: string;
  @IsOptional() @IsString() @MaxLength(100) wilaya?: string;
  @IsOptional() @IsIn(DIRECTORY_TYPES) type?: DirectoryType;
  @IsOptional() @Transform(toBool) @IsBoolean() openNow?: boolean;
  @IsOptional() @Transform(toBool) @IsBoolean() booking?: boolean;
  @IsOptional() @Type(() => Number) @IsNumber() @Min(-90) @Max(90) latitude?: number;
  @IsOptional() @Type(() => Number) @IsNumber() @Min(-180) @Max(180) longitude?: number;
  @IsOptional() @Type(() => Number) @IsNumber() @Min(1) @Max(500) radiusKm?: number;
  @IsOptional() @Type(() => Number) @IsNumber() @Min(1) @Max(1000) page?: number;
  @IsOptional() @Type(() => Number) @IsNumber() @Min(1) @Max(50) limit?: number;
}

export class DirectorySuggestDto {
  @IsString() @MaxLength(120) q: string;
  @IsOptional() @IsString() @MaxLength(100) wilaya?: string;
}
