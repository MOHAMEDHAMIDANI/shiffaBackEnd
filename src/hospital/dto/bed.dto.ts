import { IsDateString, IsNotEmpty, IsOptional, IsString, IsUUID, MaxLength } from 'class-validator';

export class AssignBedDto {
  @IsUUID()
  bedId: string;

  @IsUUID()
  patientId: string;

  @IsOptional()
  @IsString()
  @MaxLength(1000)
  reason?: string;

  @IsOptional()
  @IsUUID()
  clinicId?: string;
}

export class AssignBedNewPatientDto {
  @IsUUID()
  bedId: string;

  @IsString()
  @IsNotEmpty()
  @MaxLength(100)
  firstName: string;

  @IsString()
  @IsNotEmpty()
  @MaxLength(100)
  lastName: string;

  @IsOptional()
  @IsString()
  @MaxLength(30)
  phoneNumber?: string;

  @IsOptional()
  @IsString()
  @MaxLength(50)
  civilId?: string;

  @IsOptional()
  @IsDateString()
  dateOfBirth?: string;

  @IsOptional()
  @IsString()
  @MaxLength(1000)
  reason?: string;

  @IsUUID()
  clinicId: string;

  /** Ignored — the signed-in user is recorded. Kept so older clients still validate. */
  @IsOptional()
  @IsUUID()
  assignedById?: string;
}
