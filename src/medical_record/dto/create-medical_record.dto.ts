import {
  IsNotEmpty,
  IsOptional,
  IsString,
  IsUUID,
  IsEnum,
  MaxLength,
} from 'class-validator';
import { security_level } from 'src/common/enum/all.enum';

export class CreateMedicalRecordDto {
  @IsUUID()
  @IsOptional()
  userId?: string;

  @IsUUID()
  @IsOptional()
  patientId?: string;

  @IsUUID()
  @IsOptional()
  branchId?: string;

  @IsUUID()
  @IsOptional()
  visitId?: string;

  @IsString()
  @IsNotEmpty()
  @MaxLength(100)
  recordType: string;

  @IsNotEmpty()
  data: any;

  @IsUUID()
  @IsNotEmpty()
  createdBy: string;

  @IsString()
  @IsNotEmpty()
  @MaxLength(50)
  createdByType: string;

  @IsEnum(security_level)
  @IsOptional()
  securityLevel?: security_level;
}
