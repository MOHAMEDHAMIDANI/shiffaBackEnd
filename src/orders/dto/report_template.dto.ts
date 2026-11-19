import {
  IsString,
  IsOptional,
  IsEnum,
  IsArray,
  IsUUID,
  IsObject,
} from 'class-validator';
import { radiology_modality } from 'src/common/enum/all.enum';
import { TemplateField } from '../entity/report_template.entity';

export class CreateReportTemplateDto {
  @IsString()
  name: string;

  @IsOptional()
  @IsEnum(radiology_modality)
  modalityType?: radiology_modality;

  @IsOptional()
  @IsArray()
  templateSchema?: TemplateField[];

  @IsOptional()
  @IsString()
  findingsBase?: string;

  @IsOptional()
  @IsString()
  impressionBase?: string;

  /** Rich template body (TipTap HTML), sanitized server-side. */
  @IsOptional()
  @IsString()
  bodyHtml?: string;
}

export class UpdateReportTemplateDto {
  @IsOptional()
  @IsString()
  name?: string;

  @IsOptional()
  @IsEnum(radiology_modality)
  modalityType?: radiology_modality;

  @IsOptional()
  @IsArray()
  templateSchema?: TemplateField[];

  @IsOptional()
  @IsString()
  findingsBase?: string;

  @IsOptional()
  @IsString()
  impressionBase?: string;

  @IsOptional()
  @IsString()
  bodyHtml?: string;
}

export class ApplyTemplateDto {
  @IsUUID()
  templateId: string;

  @IsObject()
  values: Record<string, string | number | boolean>;
}
