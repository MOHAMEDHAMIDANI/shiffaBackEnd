import { Type } from 'class-transformer';
import {
  ArrayMaxSize,
  ArrayMinSize,
  IsArray,
  IsDateString,
  IsInt,
  IsOptional,
  IsString,
  IsUUID,
  Matches,
  Max,
  MaxLength,
  Min,
  ValidateNested,
} from 'class-validator';

const HHMM = /^([01]\d|2[0-3]):[0-5]\d$/;

export class LabHoursRowDto {
  @IsInt() @Min(0) @Max(6) dayOfWeek: number;
  @Matches(HHMM) openTime: string;
  @Matches(HHMM) closeTime: string;
  @IsOptional() @IsInt() @Min(5) @Max(120) slotMinutes?: number;
  @IsOptional() @IsInt() @Min(1) @Max(50) parallelCapacity?: number;
}

export class ReplaceLabHoursDto {
  @IsArray() @ArrayMaxSize(70) @ValidateNested({ each: true }) @Type(() => LabHoursRowDto)
  rows: LabHoursRowDto[];
}

export class BookTestsDto {
  /** Catalog items (tests or panels) of this lab. */
  @IsArray() @ArrayMinSize(1) @ArrayMaxSize(60) @IsUUID('all', { each: true })
  catalogItemIds: string[];
  @IsDateString() slotStart: string;
  /** Desk booking only: the patient (patients booking online use their own record). */
  @IsOptional() @IsUUID() patientId?: string;
  @IsOptional() @IsString() @MaxLength(160) prescriberName?: string;
}
