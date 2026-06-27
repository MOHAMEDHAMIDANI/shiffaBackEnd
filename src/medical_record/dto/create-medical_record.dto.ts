import {
  IsNotEmpty,
  IsOptional,
  IsString,
  IsUUID,
  MaxLength,
} from 'class-validator';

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
}
