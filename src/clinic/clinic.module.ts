import { FacilityArchiveService } from './facility-archive.service';
import { PatientAccessService } from 'src/patient/patient-access.service';
import { Module, forwardRef } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { ClinicController } from './clinic.controller';
import { FacilityStampController } from './facility-stamp.controller';
import { FacilityStampService } from './facility-stamp.service';
import { ClinicService } from './clinic.service';
import { ClinicEntity } from './entity/clinic.entity';
import { ClinicRepository } from './clinic.repository';
import { JwtModule } from '@nestjs/jwt';
import { ClinicBranchEntity } from 'src/clinic_branch/entity/clinic_branch.entity';
import { ClinicBranchModule } from 'src/clinic_branch/clinic_branch.module';
import { ClinicOwnerEntity } from 'src/clinic_owner/entity/clinic_owner.entity';
import { ClinicOwnerModule } from 'src/clinic_owner/clinic_owner.module';
import { ClinicStaffModule } from 'src/clinic_staff/clinic_staff.module';
import { DoctorBranchAssociationEntity } from 'src/doctor-branch-association/doctor_branch_associations.entity';

import { SearchModule } from 'src/search/search.module';
import { SubscriptionModule } from 'src/subscription/subscription.module';

@Module({
  imports: [
    TypeOrmModule.forFeature([
      ClinicEntity,
      ClinicBranchEntity,
      ClinicOwnerEntity,
      DoctorBranchAssociationEntity,
    ]),
    JwtModule,
    forwardRef(() => ClinicBranchModule),
    forwardRef(() => ClinicOwnerModule),
    forwardRef(() => ClinicStaffModule),
    forwardRef(() => SearchModule),
    forwardRef(() => SubscriptionModule),
  ],
  controllers: [ClinicController, FacilityStampController],
  // PatientAccessService only needs DataSource; provided directly like other modules.
  providers: [ClinicService, ClinicRepository, PatientAccessService, FacilityStampService, FacilityArchiveService],
  exports: [ClinicRepository, ClinicService, FacilityStampService, FacilityArchiveService],
})
export class ClinicModule {}
