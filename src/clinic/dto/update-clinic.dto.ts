import { PartialType } from '@nestjs/swagger';
import { CreateClinicDto } from './create-clinic.dto';
import { IsOptional, IsString, IsUUID } from 'class-validator';

export class UpdateClinicDto extends PartialType(CreateClinicDto) {
  /** Assigns this internal-department clinic to a specific branch of its parent clinic. */
  @IsOptional()
  @IsString()
  @IsUUID('4')
  parentBranchId?: string;
}

