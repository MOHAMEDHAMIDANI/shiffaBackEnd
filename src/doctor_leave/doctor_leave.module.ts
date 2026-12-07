import { Module, forwardRef } from '@nestjs/common';
import { FacilityClosureModule } from 'src/facility_closure/facility-closure.module';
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
import { DoctorBranchAssociationModule } from '../doctor-branch-association/doctor-branch-association.module';
import { ClinicStaffModule } from 'src/clinic_staff/clinic_staff.module';
import { ClinicBranchModule } from 'src/clinic_branch/clinic_branch.module';
import { LeaveModule } from 'src/leave/leave.module';
// 🆕 NEW entities and repositories
import { LeaveCreditTransactionEntity } from './entity/leave_credit_transaction.entity';
import { LeaveAppointmentConflictEntity } from './entity/leave_appointment_conflict.entity';
import { LeaveCreditTransactionRepository } from './repositories/leave_credit_transaction.repository';
import { LeaveConflictRepository } from './repositories/leave_conflict.repository';

@Module({
  imports: [
    TypeOrmModule.forFeature([
      DoctorLeaveRequestEntity,
      DoctorLeaveBranchEntity,
      // 🆕 NEW entities
      LeaveCreditTransactionEntity,
      LeaveAppointmentConflictEntity,
    ]),
    JwtModule,
    DoctorModule,
    ClinicOwnerModule,
    AppointmentModule,
    DoctorBranchAssociationModule,
    ClinicStaffModule,
    ClinicBranchModule,
    LeaveModule,
    forwardRef(() => FacilityClosureModule),
  ],
  controllers: [DoctorLeaveController],
  providers: [
    DoctorLeaveService,
    DoctorLeaveRepository,
    DoctorLeaveBranchRepository,
    // 🆕 NEW repositories
    LeaveCreditTransactionRepository,
    LeaveConflictRepository,
    AuthGuard,
    RolesGuard,
  ],
  exports: [DoctorLeaveService],
})
export class DoctorLeaveModule {}
