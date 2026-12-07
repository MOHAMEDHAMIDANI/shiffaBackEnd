import { Module, forwardRef } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { ClinicStaffEntity } from './entity/clinic_staff.entity';
import { StaffScheduleEntity } from './entity/staff_schedule.entity';
import { StaffLeaveEntity } from './entity/staff_leave.entity';
import { StaffLeaveCreditTransactionEntity } from './entity/staff_leave_credit.entity';
import { ClinicRoleEntity } from './entity/clinic_role.entity';
import { ClinicStaffAuditLogEntity } from './entity/clinic_staff_audit_log.entity';
import { StaffBranchAssociationEntity } from './entity/staff_branch_association.entity';
import { StaffAssignmentRoleEntity } from './entity/staff_assignment_role.entity';
import { StaffBranchAssociationRepository } from './staff_branch_association.repository';
import { SubscriptionModule } from 'src/subscription/subscription.module';
import { ClinicStaffRepository } from './clinic_staff.repository';
import { StaffScheduleRepository } from './staff_schedule.repository';
import { StaffLeaveRepository } from './staff_leave.repository';
import { StaffLeaveCreditRepository } from './staff_leave_credit.repository';
import { ClinicRoleRepository } from './clinic_role.repository';
import { ClinicStaffAuditLogRepository } from './clinic_staff_audit_log.repository';
import { ClinicStaffService } from './clinic_staff.service';
import { ClinicStaffController } from './clinic_staff.controller';
import { UserModule } from 'src/user/user.module';
import { ClinicModule } from 'src/clinic/clinic.module';
import { ClinicEntity } from 'src/clinic/entity/clinic.entity';
import { ClinicBranchModule } from 'src/clinic_branch/clinic_branch.module';
import { ChatSystemModule } from 'src/chat_message/chat_system.module';
import { ClinicOwnerModule } from 'src/clinic_owner/clinic_owner.module';
import { OtpModule } from 'src/otp/otp.module';
import { JwtModule } from '@nestjs/jwt';
import { StaffLeaveScheduler } from './staff_leave.scheduler';

import { LeaveModule } from 'src/leave/leave.module';

@Module({
  imports: [
    TypeOrmModule.forFeature([
      ClinicStaffEntity,
      StaffScheduleEntity,
      StaffLeaveEntity,
      StaffLeaveCreditTransactionEntity,
      ClinicRoleEntity,
      ClinicStaffAuditLogEntity,
      StaffBranchAssociationEntity,
      StaffAssignmentRoleEntity,
      ClinicEntity,
    ]),
    forwardRef(() => SubscriptionModule),
    LeaveModule,
    forwardRef(() => UserModule),
    forwardRef(() => ClinicModule),
    forwardRef(() => ClinicBranchModule),
    ChatSystemModule,
    forwardRef(() => ClinicOwnerModule),
    OtpModule,
    JwtModule,
  ],
  controllers: [ClinicStaffController],
  providers: [
    ClinicStaffService,
    ClinicStaffRepository,
    StaffScheduleRepository,
    StaffLeaveRepository,
    StaffLeaveCreditRepository,
    ClinicRoleRepository,
    ClinicStaffAuditLogRepository,
    StaffBranchAssociationRepository,
    StaffLeaveScheduler,
  ],
  exports: [
    ClinicStaffService,
    ClinicStaffRepository,
    StaffLeaveCreditRepository,
    StaffBranchAssociationRepository,
    StaffScheduleRepository,
    ClinicRoleRepository,
    ClinicStaffAuditLogRepository,
  ],
})
export class ClinicStaffModule {}
