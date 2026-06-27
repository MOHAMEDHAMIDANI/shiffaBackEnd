import { Controller } from '@nestjs/common';
import { DoctorBranchAssociationService } from './doctor-branch-association.service';

@Controller('doctor-branch-association')
export class DoctorBranchAssociationController {
  constructor(
    private readonly doctorBranchAssociationService: DoctorBranchAssociationService,
  ) {}
}
