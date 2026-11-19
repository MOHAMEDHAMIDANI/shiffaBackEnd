import { Type } from 'class-transformer';
import {
  ArrayMaxSize,
  IsArray,
  IsBoolean,
  IsIn,
  IsInt,
  IsNumber,
  IsOptional,
  IsString,
  IsUUID,
  Matches,
  Max,
  MaxLength,
  Min,
  ValidateNested,
} from 'class-validator';
import { radiology_modality } from 'src/common/enum/all.enum';

const MODALITIES = Object.values(radiology_modality);
const HHMM = /^([01]\d|2[0-3]):[0-5]\d$/;

export class UpsertExamDto {
  @IsString() @MaxLength(200) name: string;
  @IsIn(MODALITIES) modality: string;
  @IsOptional() @IsString() @MaxLength(30) code?: string;
  @IsOptional() @IsString() @MaxLength(150) bodyRegion?: string;
  @IsOptional() @IsBoolean() contrast?: boolean;
  @IsOptional() @IsInt() @Min(5) @Max(240) durationMin?: number;
  @IsOptional() @IsString() @MaxLength(2000) preparationText?: string;
  @IsOptional() @IsNumber() @Min(0) price?: number;
  @IsOptional() @IsBoolean() onlineBookable?: boolean;
  @IsOptional() @IsBoolean() isActive?: boolean;
}

export class ScheduleRowDto {
  @IsIn(MODALITIES) modality: string;
  @IsInt() @Min(0) @Max(6) dayOfWeek: number;
  @Matches(HHMM) openTime: string;
  @Matches(HHMM) closeTime: string;
  @IsInt() @Min(1) @Max(20) parallelCapacity: number;
}

export class ReplaceScheduleDto {
  @IsArray() @ArrayMaxSize(200) @ValidateNested({ each: true }) @Type(() => ScheduleRowDto)
  rows: ScheduleRowDto[];
}

export class BookExamDto {
  @IsUUID() examId: string;
  /** ISO date-time of the slot start (from the slots endpoint). */
  @IsString() slotStart: string;
  @IsOptional() @IsString() @MaxLength(1000) clinicalIndication?: string;
  /** Desk booking only: the patient being booked. */
  @IsOptional() @IsUUID() patientId?: string;
  @IsOptional() @IsIn(['ROUTINE', 'URGENT', 'STAT', 'EMERGENCY']) priority?: string;
  @IsOptional() @IsString() @MaxLength(200) externalReferringDoctorName?: string;
  /** Patient: schedule an exam a doctor already ordered (referral) instead of creating one. */
  @IsOptional() @IsUUID() orderId?: string;
}


export class CheckInDto {
  /** Exam from the catalog when the order has none (walk-in, referral). */
  @IsOptional() @IsUUID() examId?: string;
  @IsOptional() @IsUUID() conventionId?: string;
  @IsOptional() @IsNumber() @Min(0) amount?: number;
  @IsOptional() @IsIn(['CASH', 'CARD', 'BANK_TRANSFER', 'MOBILE_PAYMENT', 'OTHER']) method?: string;
  @IsOptional() @IsString() @MaxLength(100) reference?: string;
  @IsOptional() @IsBoolean() payLater?: boolean;
}

export class CollectDto {
  @IsOptional() @IsNumber() @Min(0) amount?: number;
  @IsOptional() @IsIn(['CASH', 'CARD', 'BANK_TRANSFER', 'MOBILE_PAYMENT', 'OTHER']) method?: string;
  @IsOptional() @IsString() @MaxLength(100) reference?: string;
}

export class ConventionDto {
  @IsOptional() @IsString() @MaxLength(150) name?: string;
  @IsOptional() @IsIn(['CNAS', 'CASNOS', 'COMPANY', 'MUTUAL', 'OTHER']) type?: string;
  @IsOptional() @IsNumber() @Min(0) @Max(100) coveragePct?: number;
  @IsOptional() capPerExam?: number | null;
  @IsOptional() @IsBoolean() isActive?: boolean;
}
