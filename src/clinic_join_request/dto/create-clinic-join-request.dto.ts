import {
  IsArray,
  IsEnum,
  IsNotEmpty,
  IsNumber,
  IsOptional,
  IsString,
  IsUUID,
  Min,
} from 'class-validator';

export class CreateClinicJoinRequestDto {
  @IsUUID()
  @IsNotEmpty()
  clinicId: string;

  @IsArray()
  @IsUUID('4', { each: true })
  @IsNotEmpty()
  branchIds: string[];

  @IsString()
  @IsNotEmpty()
  doctorCode: string; // Email or phone number

  @IsOptional()
  @IsString()
  message?: string;

  @IsOptional()
  @IsNumber()
  @Min(0)
  proposedFee?: number;

  @IsOptional()
  @IsEnum(['PRIMARY', 'PART_TIME', 'VISITING', 'CONTRACT'])
  proposedAssociationType?: string;
}
