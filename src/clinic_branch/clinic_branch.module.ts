import { Module } from '@nestjs/common';
import { ClinicBranchController } from './clinic_branch.controller';
import { ClinicBranchService } from './clinic_branch.service';

@Module({
  controllers: [ClinicBranchController],
  providers: [ClinicBranchService]
})
export class ClinicBranchModule {}
