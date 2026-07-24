import { forwardRef, Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { JwtModule } from '@nestjs/jwt';
import { DoctorController, PublicDoctorController } from './doctor.controller';
import { DoctorService } from './doctor.service';
import { DoctorEntity } from './entity/doctor.entity';
import { DoctorRepository } from './doctor.repository';

import { AuthGuard } from 'src/auth/auth.guard';
import { RolesGuard } from 'src/common/guards/roles.guard';
import { DoctorClinicEntity } from 'src/doctor_clinic/entity/doctor_clinic.entity';
import { DoctorClinicRepository } from 'src/doctor_clinic/doctor_clinic.repository';
import { ClinicOwnerModule } from 'src/clinic_owner/clinic_owner.module';
import { DoctorBranchAssociationModule } from 'src/doctor-branch-association/doctor-branch-association.module';
import { UserModule } from 'src/user/user.module';
import { DoctorAvailabilityRepository } from 'src/doctor_availability/doctor_availability.repository';
import { DoctorAvailabilityModule } from 'src/doctor_availability/doctor_availability.module';
import { OtpModule } from 'src/otp/otp.module';
import { RatingModule } from '../rating/rating.module';
import { SearchModule } from 'src/search/search.module';
import { SubscriptionModule } from 'src/subscription/subscription.module';
import { ClinicStaffModule } from 'src/clinic_staff/clinic_staff.module';
import { ClinicBranchModule } from 'src/clinic_branch/clinic_branch.module';

@Module({
  imports: [
    TypeOrmModule.forFeature([DoctorEntity, DoctorClinicEntity]),
    JwtModule,
    ClinicOwnerModule,
    DoctorBranchAssociationModule,
    UserModule,
    forwardRef(() => DoctorAvailabilityModule),
    OtpModule,
    forwardRef(() => RatingModule),
    forwardRef(() => SearchModule),
    forwardRef(() => SubscriptionModule),
    ClinicStaffModule,
    forwardRef(() => ClinicBranchModule),
  ],
  controllers: [DoctorController, PublicDoctorController],
  providers: [
    DoctorService,

    DoctorRepository,
    DoctorClinicRepository,
    AuthGuard,
    RolesGuard,
  ],
  exports: [DoctorService, DoctorRepository, DoctorClinicRepository],
})
export class DoctorModule {}
