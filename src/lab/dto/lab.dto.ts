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
  ValidateIf,
  ValidateNested,
} from 'class-validator';

const DAY = /^\d{4}-\d{2}-\d{2}$/;

export class EnableCatalogEntryDto {
  @IsOptional() @IsUUID() testId?: string;
  @IsOptional() @IsUUID() panelId?: string;
  @IsOptional() @IsNumber() @Min(0) price?: number;
}

export class EnableCatalogDto {
  @IsArray() @ArrayMaxSize(500) @ValidateNested({ each: true }) @Type(() => EnableCatalogEntryDto)
  entries: EnableCatalogEntryDto[];
}

export class UpdateCatalogItemDto {
  @IsOptional() @IsNumber() @Min(0) price?: number;
  @IsOptional() @ValidateIf((_o, v) => v !== null) @IsInt() @Min(0) @Max(2000) tatHours?: number | null;
  @IsOptional() @IsBoolean() outsourced?: boolean;
  @IsOptional() @IsBoolean() active?: boolean;
}

export class CatalogItemIdsDto {
  @IsArray() @ArrayMinSize(1) @ArrayMaxSize(100) @IsUUID('all', { each: true })
  catalogItemIds: string[];
}

export class SuggestDto {
  @IsArray() @ArrayMaxSize(100) @IsString({ each: true }) @MaxLength(200, { each: true })
  requested: string[];
}

export class WalkInDto extends CatalogItemIdsDto {
  @IsOptional() @IsUUID() patientId?: string;
  @IsOptional() @IsString() @MaxLength(100) firstName?: string;
  @IsOptional() @IsString() @MaxLength(100) lastName?: string;
  @IsOptional() @IsString() @MaxLength(30) phone?: string;
  @IsOptional() @Matches(DAY) birthDate?: string;
  @IsOptional() @IsIn(['MALE', 'FEMALE']) gender?: 'MALE' | 'FEMALE';
  @IsOptional() @IsIn(['ROUTINE', 'URGENT', 'STAT']) priority?: 'ROUTINE' | 'URGENT' | 'STAT';
  @IsOptional() @IsString() @MaxLength(200) prescriberName?: string;
  @IsOptional() @IsString() @MaxLength(2000) clinicalIndication?: string;
}

export class FindRequestsDto {
  @IsOptional() @IsString() @MaxLength(100) code?: string;
  @IsOptional() @IsString() @MaxLength(30) phone?: string;
  @IsOptional() @IsString() @MaxLength(200) name?: string;
  @IsOptional() @Matches(DAY) birthDate?: string;
}

export class RejectSpecimenDto {
  @IsString() @MaxLength(300) reason: string;
}

export class LabelsDto {
  @IsOptional() @IsArray() @ArrayMaxSize(50) @IsUUID('all', { each: true }) specimenIds?: string[];
}

export class ResultInputDto {
  @IsUUID() itemId: string;
  @IsOptional() value: string | number | null;
  @IsOptional() @IsString() @MaxLength(2000) comment?: string | null;
}

export class SaveResultsDto {
  @IsArray() @ArrayMaxSize(200) @ValidateNested({ each: true }) @Type(() => ResultInputDto)
  results: ResultInputDto[];
}

export class TechValidateDto {
  @IsOptional() @IsArray() @ArrayMaxSize(200) @IsUUID('all', { each: true }) itemIds?: string[];
}

export class SignReportDto {
  @IsOptional() @IsArray() @ArrayMaxSize(200) @IsUUID('all', { each: true }) itemIds?: string[];
  @IsOptional() @IsString() @MaxLength(4000) comment?: string | null;
}

export class ReopenDto {
  @IsArray() @ArrayMinSize(1) @ArrayMaxSize(200) @IsUUID('all', { each: true }) itemIds: string[];
  @IsString() @MaxLength(500) reason: string;
}

export class PatientSexDto {
  @IsIn(['MALE', 'FEMALE']) gender: 'MALE' | 'FEMALE';
}

export class OwnRangeBodyDto {
  @IsOptional() @IsIn(['MALE', 'FEMALE']) sex?: 'MALE' | 'FEMALE' | null;
  @IsOptional() @IsInt() @Min(0) ageMinDays?: number | null;
  @IsOptional() @IsInt() @Min(0) ageMaxDays?: number | null;
  @IsOptional() @IsNumber() low?: number | null;
  @IsOptional() @IsNumber() high?: number | null;
  @IsOptional() @IsNumber() criticalLow?: number | null;
  @IsOptional() @IsNumber() criticalHigh?: number | null;
  @IsOptional() @IsString() @MaxLength(200) text?: string | null;
}

export class OwnChoiceDto {
  @IsString() @MaxLength(80) value: string;
  @IsOptional() @IsBoolean() abnormal?: boolean;
}

const SECTIONS_DTO = ['HEMATO', 'BIOCHIMIE', 'SEROLOGIE', 'IMMUNO', 'HORMONO', 'MICROBIO', 'PARASITO', 'URINES', 'COAG'];

export class OwnTestBodyDto {
  @IsString() @Matches(/^[A-Za-z0-9_-]{2,30}$/) code: string;
  @IsString() @MaxLength(160) nameFr: string;
  @IsOptional() @IsString() @MaxLength(160) nameEn?: string;
  @IsOptional() @IsString() @MaxLength(160) nameAr?: string;
  @IsOptional() @IsArray() @ArrayMaxSize(20) @IsString({ each: true }) @MaxLength(80, { each: true }) synonyms?: string[];
  @IsIn(SECTIONS_DTO) section: string;
  @IsOptional() @IsString() @MaxLength(30) specimenType?: string;
  @IsOptional() @IsString() @MaxLength(20) tube?: string;
  @IsOptional() @IsString() @MaxLength(30) unit?: string;
  @IsIn(['NUMERIC', 'TEXT', 'CHOICE']) resultType: 'NUMERIC' | 'TEXT' | 'CHOICE';
  @IsOptional() @IsArray() @ArrayMaxSize(30) @ValidateNested({ each: true }) @Type(() => OwnChoiceDto) choices?: OwnChoiceDto[];
  @IsOptional() @IsInt() @Min(0) @Max(4) decimals?: number;
  @IsOptional() @IsBoolean() fasting?: boolean;
  @IsOptional() @IsInt() @Min(1) @Max(2000) tatHours?: number;
  @IsOptional() @IsNumber() @Min(0) price?: number;
  @IsOptional() @IsBoolean() active?: boolean;
  @IsOptional() @IsArray() @ArrayMaxSize(30) @ValidateNested({ each: true }) @Type(() => OwnRangeBodyDto) ranges?: OwnRangeBodyDto[];
}

export class UpdateOwnTestBodyDto {
  @IsOptional() @IsString() @MaxLength(160) nameFr?: string;
  @IsOptional() @IsString() @MaxLength(160) nameEn?: string;
  @IsOptional() @IsString() @MaxLength(160) nameAr?: string;
  @IsOptional() @IsArray() @ArrayMaxSize(20) @IsString({ each: true }) synonyms?: string[];
  @IsOptional() @IsIn(SECTIONS_DTO) section?: string;
  @IsOptional() @IsString() @MaxLength(30) specimenType?: string;
  @IsOptional() @IsString() @MaxLength(20) tube?: string;
  @IsOptional() @IsString() @MaxLength(30) unit?: string;
  @IsOptional() @IsIn(['NUMERIC', 'TEXT', 'CHOICE']) resultType?: 'NUMERIC' | 'TEXT' | 'CHOICE';
  @IsOptional() @IsArray() @ArrayMaxSize(30) @ValidateNested({ each: true }) @Type(() => OwnChoiceDto) choices?: OwnChoiceDto[];
  @IsOptional() @IsInt() @Min(0) @Max(4) decimals?: number;
  @IsOptional() @IsBoolean() fasting?: boolean;
  @IsOptional() @IsInt() @Min(1) @Max(2000) tatHours?: number;
  @IsOptional() @IsBoolean() active?: boolean;
  @IsOptional() @IsArray() @ArrayMaxSize(30) @ValidateNested({ each: true }) @Type(() => OwnRangeBodyDto) ranges?: OwnRangeBodyDto[];
}

export class RangesBodyDto {
  @IsArray() @ArrayMaxSize(30) @ValidateNested({ each: true }) @Type(() => OwnRangeBodyDto) ranges: OwnRangeBodyDto[];
}
