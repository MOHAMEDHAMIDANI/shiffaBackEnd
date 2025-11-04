import { PartialType } from '@nestjs/swagger';
import { CreateClinicBranchDto } from './create-clinic_branch.dto';

export class UpdateClinicBranchDto extends PartialType(CreateClinicBranchDto) {}


