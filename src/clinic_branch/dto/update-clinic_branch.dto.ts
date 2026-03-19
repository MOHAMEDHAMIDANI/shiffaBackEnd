import { IsNumber, IsOptional } from 'class-validator';
import { PartialType } from '@nestjs/swagger';
import { CreateBranchDto } from './create-clinic_branch.dto';

export class UpdateClinicBranchDto extends PartialType(CreateBranchDto) {
  @IsOptional()
  @IsNumber()
  rating?: number;

  @IsOptional()
  @IsNumber()
  ratingCount?: number;
}


