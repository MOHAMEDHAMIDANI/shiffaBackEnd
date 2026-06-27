import { Module } from '@nestjs/common';
import { DoctorBranchAssociationService } from './doctor-branch-association.service';
import { DoctorBranchAssociationController } from './doctor-branch-association.controller';
import { TypeOrmModule } from '@nestjs/typeorm';
import { DoctorBranchAssociationEntity } from './doctor_branch_associations.entity';
import { DoctorBranchAssociationRepository } from './doctor_branch_association.repository';

@Module({
  imports: [TypeOrmModule.forFeature([DoctorBranchAssociationEntity])],
  controllers: [DoctorBranchAssociationController],
  providers: [
    DoctorBranchAssociationService,
    DoctorBranchAssociationRepository,
  ],
  exports: [DoctorBranchAssociationService, DoctorBranchAssociationRepository],
})
export class DoctorBranchAssociationModule {}
