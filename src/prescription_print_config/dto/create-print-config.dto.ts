import {
  IsArray,
  IsBoolean,
  IsIn,
  IsOptional,
  IsString,
  IsUUID,
  ValidateNested,
} from 'class-validator';
import { Type } from 'class-transformer';
import {
  ALL_PRINT_FIELDS,
  PrintFieldKey,
} from '../entity/prescription_print_config_field.entity';

export class UpsertPrintFieldDto {
  @IsIn(ALL_PRINT_FIELDS)
  fieldKey: PrintFieldKey;

  @IsBoolean()
  isVisible: boolean;
}

export class CreatePrescriptionPrintConfigDto {
  @IsUUID()
  doctorId: string;

  @IsUUID()
  @IsOptional()
  clinicId?: string;

  @IsString()
  @IsOptional()
  primaryColor?: string;

  @IsString()
  @IsOptional()
  secondaryColor?: string;

  @IsBoolean()
  @IsOptional()
  showLogo?: boolean;

  @IsArray()
  @ValidateNested({ each: true })
  @Type(() => UpsertPrintFieldDto)
  @IsOptional()
  fields?: UpsertPrintFieldDto[];
}
