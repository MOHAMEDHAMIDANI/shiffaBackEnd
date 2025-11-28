import { Module } from '@nestjs/common';
import { DoctorLeaveController } from './doctor_leave.controller';
import { DoctorLeaveService } from './doctor_leave.service';
import { DoctorLeaveRepository } from './doctor_leave.repository';
import { TypeOrmModule } from '@nestjs/typeorm';
import { DoctorLeaveRequestEntity } from './entity/doctor_leave.entity';
import { DoctorModule } from 'src/doctor/doctor.module';
import { ClinicOwnerModule } from 'src/clinic_owner/clinic_owner.module';
import { AuthGuard } from 'src/auth/auth.guard';
import { RolesGuard } from 'src/common/guards/roles.guard';
import { JwtModule } from '@nestjs/jwt';
import { AppointmentModule } from 'src/appointment/appointment.module';
import { DoctorLeaveBranchRepository } from './doctor_leave_branch.repository';
import { DoctorLeaveBranchEntity } from './entity/doctor_leave_branch.entity';
import { DoctorBranchAssociationModule } from 'src/doctor-branch-association/doctor-branch-association.module';

@Module({
  imports: [
    TypeOrmModule.forFeature([
      DoctorLeaveRequestEntity,
      DoctorLeaveBranchEntity,
    ]),
    JwtModule,
    DoctorModule,
    ClinicOwnerModule,
    AppointmentModule,
    DoctorBranchAssociationModule
  ],
  controllers: [DoctorLeaveController],
  providers: [
    DoctorLeaveService,
    DoctorLeaveRepository,
    DoctorLeaveBranchRepository,
    AuthGuard,
    RolesGuard,
  ],
})
export class DoctorLeaveModule {}
