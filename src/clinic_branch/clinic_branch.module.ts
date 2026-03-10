import { Module } from '@nestjs/common';
import { ClinicBranchController } from './clinic_branch.controller';
import { ClinicBranchService } from './clinic_branch.service';
import { TypeOrmModule } from '@nestjs/typeorm';
import { ClinicBranchEntity } from './entity/clinic_branch.entity';
import { ClinicBranchRepository } from './clinic_branch.repository';
import { DoctorBranchAssociationEntity } from 'src/doctor-branch-association/doctor_branch_associations.entity';

@Module({
  imports: [TypeOrmModule.forFeature([ClinicBranchEntity, DoctorBranchAssociationEntity])],
  controllers: [ClinicBranchController],
  providers: [ClinicBranchService, ClinicBranchRepository],
  exports: [ClinicBranchService, ClinicBranchRepository],
})
export class ClinicBranchModule { }
