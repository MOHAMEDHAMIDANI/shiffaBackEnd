import { Type } from 'class-transformer';
import {
  ArrayMaxSize,
  IsArray,
  IsBoolean,
  IsDateString,
  IsIn,
  IsInt,
  IsNumber,
  IsObject,
  IsOptional,
  IsString,
  IsUUID,
  Max,
  MaxLength,
  Min,
  ValidateNested,
} from 'class-validator';

/** FDI permanent (11-48) and primary (51-85) teeth. */
export const FDI_TEETH: number[] = [
  ...[1, 2, 3, 4].flatMap((q) => Array.from({ length: 8 }, (_, i) => q * 10 + i + 1)),
  ...[5, 6, 7, 8].flatMap((q) => Array.from({ length: 5 }, (_, i) => q * 10 + i + 1)),
];

// ─── Treatment plan ────────────────────────────────────────────

export const PLAN_STATUSES = ['draft', 'proposed', 'approved', 'in_progress', 'completed', 'cancelled'] as const;
export const PLAN_PRIORITIES = ['routine', 'urgent', 'cosmetic'] as const;
export const PROCEDURE_STATUSES = ['pending', 'completed', 'skipped'] as const;

export class PlanProcedureDto {
  @IsOptional() @IsString() @MaxLength(40)
  id?: string;

  @IsOptional() @IsInt() @IsIn(FDI_TEETH)
  toothNumber?: number | null;

  /** Several teeth for one act (bridge, scaling of a sextant). */
  @IsOptional() @IsArray() @ArrayMaxSize(32) @IsInt({ each: true }) @IsIn(FDI_TEETH, { each: true })
  teeth?: number[];

  @IsOptional() @IsString() @MaxLength(40)
  code?: string;

  /** Facility price list line the fee came from. */
  @IsOptional() @IsUUID()
  priceListItemId?: string;

  @IsString() @MaxLength(160)
  procedureName: string;

  @IsOptional() @IsString() @MaxLength(500)
  description?: string;

  @IsNumber() @Min(0) @Max(100_000_000)
  estimatedCost: number;

  @IsOptional() @IsNumber() @Min(0) @Max(100_000_000)
  insuranceCoverage?: number;

  @IsOptional() @IsInt() @Min(1) @Max(20)
  phase?: number;

  @IsOptional() @IsInt() @Min(0) @Max(500)
  sequenceOrder?: number;

  @IsOptional() @IsDateString()
  estimatedDate?: string;

  @IsOptional() @IsIn(PROCEDURE_STATUSES)
  status?: (typeof PROCEDURE_STATUSES)[number];

  @IsOptional() @IsUUID()
  visitId?: string;

  @IsOptional() @IsString() @MaxLength(500)
  notes?: string;
}

export class CreateTreatmentPlanDto {
  @IsString() @MaxLength(200)
  title: string;

  @IsOptional() @IsString() @MaxLength(4000)
  description?: string;

  @IsOptional() @IsIn(PLAN_STATUSES)
  status?: string;

  @IsOptional() @IsIn(PLAN_PRIORITIES)
  priority?: string;

  @IsOptional() @IsArray() @ArrayMaxSize(200) @ValidateNested({ each: true }) @Type(() => PlanProcedureDto)
  procedures?: PlanProcedureDto[];

  @IsOptional() @IsBoolean()
  patientConsented?: boolean;
}

export class UpdateTreatmentPlanDto {
  @IsOptional() @IsString() @MaxLength(200)
  title?: string;

  @IsOptional() @IsString() @MaxLength(4000)
  description?: string;

  @IsOptional() @IsIn(PLAN_STATUSES)
  status?: string;

  @IsOptional() @IsIn(PLAN_PRIORITIES)
  priority?: string;

  @IsOptional() @IsArray() @ArrayMaxSize(200) @ValidateNested({ each: true }) @Type(() => PlanProcedureDto)
  procedures?: PlanProcedureDto[];

  @IsOptional() @IsBoolean()
  patientConsented?: boolean;
}

// ─── Periodontal chart ─────────────────────────────────────────

/**
 * Per-site values are validated by the service (normalizePerio): each tooth is
 * { buccal: [m, mid, d], lingual: [m, mid, d] }.
 */
export class PerioChartDto {
  @IsOptional() @IsUUID()
  visitId?: string;

  @IsObject()
  pocketDepths: Record<string, unknown>;

  @IsOptional() @IsObject()
  bleedingOnProbing?: Record<string, unknown>;

  /** Gingival margin per site: positive = recession, negative = overgrowth (mm). */
  @IsOptional() @IsObject()
  recession?: Record<string, unknown>;

  @IsOptional() @IsObject()
  mobility?: Record<string, unknown>;

  @IsOptional() @IsObject()
  furcation?: Record<string, unknown>;

  @IsOptional() @IsString() @MaxLength(4000)
  notes?: string;
}

// ─── Implants / materials ──────────────────────────────────────

export const MATERIAL_TYPES = [
  'implant', 'crown', 'bridge', 'filling_composite', 'filling_amalgam', 'veneer', 'inlay', 'onlay', 'post', 'core', 'abutment',
] as const;
export const IMPLANT_STATUSES = ['active', 'failed', 'removed', 'replaced'] as const;

export class ImplantDto {
  @IsOptional() @IsUUID()
  visitId?: string;

  @IsInt() @IsIn(FDI_TEETH)
  toothNumber: number;

  @IsIn(MATERIAL_TYPES)
  materialType: string;

  @IsOptional() @IsString() @MaxLength(100) brand?: string;
  @IsOptional() @IsString() @MaxLength(100) referenceNumber?: string;
  @IsOptional() @IsString() @MaxLength(100) lotNumber?: string;
  @IsOptional() @IsString() @MaxLength(50) size?: string;
  @IsOptional() @IsString() @MaxLength(20) shade?: string;
  @IsOptional() @IsString() @MaxLength(100) material?: string;
  @IsOptional() @IsString() @MaxLength(100) labName?: string;

  @IsDateString()
  placedDate: string;

  @IsOptional() @IsDateString() warrantyExpiry?: string;
  @IsOptional() @IsDateString() nextFollowup?: string;

  @IsOptional() @IsNumber() @Min(0) @Max(100)
  torque?: number;

  @IsOptional() @IsIn(IMPLANT_STATUSES)
  status?: string;

  @IsOptional() @IsString() @MaxLength(2000)
  notes?: string;
}

export class UpdateImplantDto {
  @IsOptional() @IsIn(MATERIAL_TYPES) materialType?: string;
  @IsOptional() @IsString() @MaxLength(100) brand?: string;
  @IsOptional() @IsString() @MaxLength(100) referenceNumber?: string;
  @IsOptional() @IsString() @MaxLength(100) lotNumber?: string;
  @IsOptional() @IsString() @MaxLength(50) size?: string;
  @IsOptional() @IsString() @MaxLength(20) shade?: string;
  @IsOptional() @IsString() @MaxLength(100) material?: string;
  @IsOptional() @IsString() @MaxLength(100) labName?: string;
  @IsOptional() @IsDateString() placedDate?: string;
  @IsOptional() @IsDateString() warrantyExpiry?: string;
  @IsOptional() @IsDateString() nextFollowup?: string;
  @IsOptional() @IsNumber() @Min(0) @Max(100) torque?: number;
  @IsOptional() @IsIn(IMPLANT_STATUSES) status?: string;
  @IsOptional() @IsString() @MaxLength(2000) notes?: string;
}

// ─── Endodontics ───────────────────────────────────────────────

export const ENDO_DIAGNOSES = [
  'reversible_pulpitis', 'irreversible_pulpitis', 'necrosis', 'periapical_abscess', 'apical_periodontitis', 'retreatment', 'trauma', 'prosthetic',
] as const;
export const ENDO_STATUSES = ['initiated', 'in_progress', 'completed', 'failed'] as const;
export const PULP_VITALITY = ['vital', 'non_vital', 'inconclusive'] as const;

export class EndoDto {
  @IsOptional() @IsUUID()
  visitId?: string;

  @IsInt() @IsIn(FDI_TEETH)
  toothNumber: number;

  @IsIn(ENDO_DIAGNOSES)
  diagnosis: string;

  @IsOptional() @IsInt() @Min(1) @Max(4) rootCount?: number;
  @IsOptional() @IsInt() @Min(1) @Max(6) canalCount?: number;

  /** { "MB": 21.5, "P": 22 } — validated by the service (canal name -> 5..40 mm). */
  @IsOptional() @IsObject() workingLengths?: Record<string, unknown>;
  /** { "MB": ["15", "20", "25"] } */
  @IsOptional() @IsObject() fileSizes?: Record<string, unknown>;

  @IsOptional() @IsString() @MaxLength(50) obturationTechnique?: string;
  @IsOptional() @IsString() @MaxLength(50) obturationMaterial?: string;
  @IsOptional() @IsIn(PULP_VITALITY) pulpVitality?: string;
  @IsOptional() @IsString() @MaxLength(50) irrigationSolution?: string;
  @IsOptional() @IsIn(ENDO_STATUSES) status?: string;
  @IsOptional() @IsInt() @Min(1) @Max(20) sessionNumber?: number;
  @IsOptional() @IsInt() @Min(1) @Max(20) totalSessions?: number;
  @IsOptional() @IsDateString() followupDate?: string;
  @IsOptional() @IsString() @MaxLength(2000) notes?: string;
}

export class UpdateEndoDto {
  @IsOptional() @IsIn(ENDO_DIAGNOSES) diagnosis?: string;
  @IsOptional() @IsInt() @Min(1) @Max(4) rootCount?: number;
  @IsOptional() @IsInt() @Min(1) @Max(6) canalCount?: number;
  @IsOptional() @IsObject() workingLengths?: Record<string, unknown>;
  @IsOptional() @IsObject() fileSizes?: Record<string, unknown>;
  @IsOptional() @IsString() @MaxLength(50) obturationTechnique?: string;
  @IsOptional() @IsString() @MaxLength(50) obturationMaterial?: string;
  @IsOptional() @IsIn(PULP_VITALITY) pulpVitality?: string;
  @IsOptional() @IsString() @MaxLength(50) irrigationSolution?: string;
  @IsOptional() @IsIn(ENDO_STATUSES) status?: string;
  @IsOptional() @IsInt() @Min(1) @Max(20) sessionNumber?: number;
  @IsOptional() @IsInt() @Min(1) @Max(20) totalSessions?: number;
  @IsOptional() @IsDateString() followupDate?: string;
  @IsOptional() @IsString() @MaxLength(2000) notes?: string;
}

// ─── Scans / X-rays ────────────────────────────────────────────

export const SCAN_TYPES = ['panoramic', 'periapical', 'bitewing', 'cbct', 'cephalometric', 'intraoral', 'photo'] as const;

/** A scan is a medical document of the patient (uploaded first), filed in the dental chart. */
export class CreateScanDto {
  @IsUUID()
  documentId: string;

  @IsIn(SCAN_TYPES)
  scanType: string;

  @IsOptional() @IsString() @MaxLength(200)
  title?: string;

  @IsOptional() @IsString() @MaxLength(50)
  scannerBrand?: string;

  @IsOptional() @IsArray() @ArrayMaxSize(52) @IsInt({ each: true }) @IsIn(FDI_TEETH, { each: true })
  linkedToothNumbers?: number[];

  @IsOptional() @IsUUID()
  visitId?: string;
}

export class UpdateScanDto {
  @IsOptional() @IsIn(SCAN_TYPES) scanType?: string;
  @IsOptional() @IsString() @MaxLength(200) title?: string;
  @IsOptional() @IsArray() @ArrayMaxSize(52) @IsInt({ each: true }) @IsIn(FDI_TEETH, { each: true })
  linkedToothNumbers?: number[];
  /** Viewer notes / markers. */
  @IsOptional() @IsObject() annotations?: Record<string, unknown>;
}

