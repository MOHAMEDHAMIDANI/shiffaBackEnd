import { PartialType } from '@nestjs/swagger';
import { CreateBranchDto } from './create-clinic_branch.dto';

export class UpdateClinicBranchDto extends PartialType(CreateBranchDto) {}


