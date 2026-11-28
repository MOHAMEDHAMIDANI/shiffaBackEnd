import { Type } from 'class-transformer';
import {
  ArrayMaxSize,
  ArrayMinSize,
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
  /** Hours for one exam only (null / absent = every exam of the modality). */
  @IsOptional() @IsUUID() examId?: string | null;
  @IsInt() @Min(0) @Max(6) dayOfWeek: number;
  @Matches(HHMM) openTime: string;
  @Matches(HHMM) closeTime: string;
  @IsInt() @Min(1) @Max(20) parallelCapacity: number;
}

export class ReplaceScheduleDto {
  @IsArray() @ArrayMaxSize(500) @ValidateNested({ each: true }) @Type(() => ScheduleRowDto)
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

/** One line of a cashier invoice: an exam / test from the catalog, or a free line. */
export class FacilityInvoiceLineDto {
  @IsIn(['CATALOG', 'FREE']) kind: 'CATALOG' | 'FREE';
  /** Exam (radiology) or catalog entry (lab) when kind = CATALOG. */
  @IsOptional() @IsUUID() catalogId?: string;
  @IsOptional() @IsString() @MaxLength(200) label?: string;
  /** Free lines only: the catalog price is always read on the server. */
  @IsOptional() @IsNumber() @Min(0) amount?: number;
  @IsOptional() @IsNumber() @Min(1) @Max(50) quantity?: number;
}

/** Cashier invoice without a request (walk-in): lines from the facility's own catalog. */
export class FacilityInvoiceDto {
  /** A registered patient, or only a name (walk-in, like the clinic billing). */
  @IsOptional() @IsUUID() patientId?: string;
  @IsOptional() @IsString() @MaxLength(200) patientName?: string;
  @IsOptional() @IsUUID() branchId?: string;
  @IsOptional() @IsUUID() conventionId?: string;
  @ValidateNested({ each: true }) @Type(() => FacilityInvoiceLineDto) @ArrayMinSize(1) @ArrayMaxSize(40)
  lines: FacilityInvoiceLineDto[];
  @IsOptional() @IsNumber() @Min(0) amount?: number;
  @IsOptional() @IsIn(['CASH', 'CARD', 'BANK_TRANSFER', 'MOBILE_PAYMENT', 'OTHER']) method?: string;
  @IsOptional() @IsString() @MaxLength(100) reference?: string;
  @IsOptional() @IsBoolean() payLater?: boolean;
  @IsOptional() @IsString() @MaxLength(500) notes?: string;
  /** Keep it as a draft (to finish and finalize later), like the clinic billing. */
  @IsOptional() @IsBoolean() draft?: boolean;
}
