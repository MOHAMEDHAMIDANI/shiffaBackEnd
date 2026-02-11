import { IsOptional, IsString, MaxLength, IsNotEmpty } from 'class-validator';

export class UpdateMedicalRecordDto {
  @IsString()
  @IsOptional()
  @MaxLength(100)
  recordType?: string;

  @IsNotEmpty()
  @IsOptional()
  data?: any;
}


