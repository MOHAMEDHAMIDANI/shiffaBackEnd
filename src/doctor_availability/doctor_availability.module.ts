import { Module, forwardRef } from '@nestjs/common';
import { JwtModule } from '@nestjs/jwt';
import { DoctorAvailabilityController } from './doctor_availability.controller';
import { DoctorAvailabilityService } from './doctor_availability.service';
import { PatientAccessService } from 'src/patient/patient-access.service';
import { TypeOrmModule } from '@nestjs/typeorm';
import { DoctorAvailabilityEntity } from './entity/doctor_availability.entity';
import { DoctorAvailabilityRepository } from './doctor_availability.repository';
import { DoctorLeaveRequestEntity } from 'src/doctor_leave/entity/doctor_leave.entity';
import { DoctorLeaveBranchEntity } from 'src/doctor_leave/entity/doctor_leave_branch.entity';
import { ClinicBranchEntity } from 'src/clinic_branch/entity/clinic_branch.entity';
import { AppointmentModule } from 'src/appointment/appointment.module';
import { DoctorModule } from 'src/doctor/doctor.module';
import { DoctorLeaveRepository } from 'src/doctor_leave/doctor_leave.repository';
import { ClinicBranchRepository } from 'src/clinic_branch/clinic_branch.repository';
import { RatingModule } from '../rating/rating.module';
import { DoctorBranchAssociationModule } from 'src/doctor-branch-association/doctor-branch-association.module';
import { DoctorBranchAssociationEntity } from 'src/doctor-branch-association/doctor_branch_associations.entity';

@Module({
  imports: [
    TypeOrmModule.forFeature([
      DoctorAvailabilityEntity,
      DoctorLeaveRequestEntity,
      DoctorLeaveBranchEntity,
      ClinicBranchEntity,
      DoctorBranchAssociationEntity,
    ]),
    JwtModule.register({}),
    forwardRef(() => AppointmentModule),
    forwardRef(() => DoctorModule),
    DoctorBranchAssociationModule,
    forwardRef(() => RatingModule),
  ],
  controllers: [DoctorAvailabilityController],
  providers: [
    DoctorAvailabilityService,
    DoctorAvailabilityRepository,
    DoctorLeaveRepository,
    ClinicBranchRepository,
    // PatientAccessService only needs DataSource; provided directly like other modules.
    PatientAccessService,
  ],
  exports: [DoctorAvailabilityService, DoctorAvailabilityRepository],
})
export class DoctorAvailabilityModule {}
