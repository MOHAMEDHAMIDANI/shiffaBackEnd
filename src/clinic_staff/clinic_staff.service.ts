import {
  Injectable,
  NotFoundException,
  BadRequestException,
  Logger,
} from '@nestjs/common';
import { ClinicStaffRepository } from './clinic_staff.repository';
import { StaffScheduleRepository } from './staff_schedule.repository';
import { StaffLeaveRepository } from './staff_leave.repository';
import { ClinicRoleRepository } from './clinic_role.repository';
import { UserRepository } from 'src/user/user.repository';
import { ClinicBranchRepository } from 'src/clinic_branch/clinic_branch.repository';
import { ConversationService } from 'src/chat_message/conversation.service';
import { OtpService } from 'src/otp/otp.service';
import { ClinicStaffAuditLogRepository } from './clinic_staff_audit_log.repository';
import { nanoid } from 'nanoid';
import { CreateClinicStaffDto } from './dto/create-clinic-staff.dto';
import { UpdateClinicStaffDto } from './dto/update-clinic-staff.dto';
import { CreateStaffScheduleDto } from './dto/create-staff-schedule.dto';
import { UpdateStaffScheduleDto } from './dto/update-staff-schedule.dto';
import { CreateStaffLeaveDto } from './dto/create-staff-leave.dto';
import { UpdateStaffLeaveStatusDto } from './dto/update-staff-leave-status.dto';
import { CreateClinicRoleDto } from './dto/create-clinic-role.dto';
import { UpdateClinicRoleDto } from './dto/update-clinic-role.dto';
import { ClaimInvitationDto } from './dto/claim-invitation.dto';
import {
  staff_status,
  role_type,
  ParticipantType,
  leave_request_status,
} from 'src/common/enum/all.enum';
import { UserEntity } from 'src/user/entity/user.entity';
import { ClinicOwnerRepository } from 'src/clinic_owner/clinic_owner.repository';

@Injectable()
export class ClinicStaffService {
  private readonly logger = new Logger(ClinicStaffService.name);

  constructor(
    private readonly staffRepository: ClinicStaffRepository,
    private readonly scheduleRepository: StaffScheduleRepository,
    private readonly leaveRepository: StaffLeaveRepository,
    private readonly roleRepository: ClinicRoleRepository,
    private readonly userRepository: UserRepository,
    private readonly branchRepository: ClinicBranchRepository,
    private readonly conversationService: ConversationService,
    private readonly otpService: OtpService,
    private readonly auditRepository: ClinicStaffAuditLogRepository,
    private readonly clinicOwnerRepository: ClinicOwnerRepository,
  ) {}

  // ==================== Multi-Tenant Isolation Helper ====================

  /**
   * Verify that the requesting user belongs to the specified clinic
   * (either as an owner or as active staff). Throws ForbiddenException if not.
   */
  private async verifyClinicAccess(
    userId: string,
    clinicId: string,
  ): Promise<void> {
    // Check if user is a clinic owner
    const ownerRecord = await this.clinicOwnerRepository.findByUserAndClinic(
      userId,
      clinicId,
    );
    if (ownerRecord) return;

    // Check if user is active staff at this clinic
    const staffRecord = await this.staffRepository.findByClinicAndUser(
      clinicId,
      userId,
    );
    if (staffRecord && staffRecord.status === staff_status.ACTIVE) return;

    throw new BadRequestException('You do not have access to this clinic');
  }

  private async logAudit(
    clinicId: string,
    staffId: string | null,
    changedById: string,
    action: string,
    oldValues?: any,
    newValues?: any,
  ) {
    try {
      await this.auditRepository.save({
        clinicId,
        staffId,
        changedById,
        action,
        oldValues,
        newValues,
      });
    } catch (error) {
      this.logger.error(`Failed to save audit log: ${error.message}`);
    }
  }

  async createStaff(dto: CreateClinicStaffDto, adminId: string): Promise<any> {
    // 0. Verify the admin belongs to this clinic
    await this.verifyClinicAccess(adminId, dto.clinicId);

    // 1. Verify branch if provided
    if (dto.branchId) {
      const branch = await this.branchRepository.findById(dto.branchId);
      if (!branch || branch.clinicId !== dto.clinicId) {
        throw new BadRequestException('Invalid branch for this clinic');
      }
    }

    // 1b. Verify custom role if provided
    if (dto.customRoleId) {
      const role = await this.roleRepository.findById(dto.customRoleId);
      if (!role || role.clinicId !== dto.clinicId) {
        throw new BadRequestException('Invalid custom role for this clinic');
      }
    }

    // 2. Find or create User
    let user: UserEntity;
    if (dto.email || dto.phoneNumber) {
      const identifier = dto.email || dto.phoneNumber;
      user = await this.userRepository.findByEmailOrPhone(identifier);
    }

    if (!user) {
      // Map staff role to global user role
      let globalRole = role_type.USER;
      if (Object.values(role_type).includes(dto.role as any)) {
        globalRole = dto.role as any;
      }

      // Generate invitation token
      const invitationToken = nanoid(32);
      const invitationExpiresAt = new Date();
      invitationExpiresAt.setDate(invitationExpiresAt.getDate() + 7); // 7 days

      user = await this.userRepository.create({
        email: dto.email,
        phoneNumber: dto.phoneNumber,
        firstName: dto.firstName,
        lastName: dto.lastName,
        role: globalRole,
        otp: null,
        isActive: false,
        invitationToken,
        invitationExpiresAt,
      });
      this.logger.log(`Created new invited staff account: ${user.id}`);

      // Send invitation email (non-blocking — log error but don't fail staff creation)
      if (user.email) {
        const staffName =
          `${dto.firstName ?? ''} ${dto.lastName ?? ''}`.trim() || 'Membre';
        this.otpService
          .sendInvitationEmail(user.email, staffName, invitationToken)
          .catch((err) =>
            this.logger.error(
              `Failed to send invitation email to ${user.email}: ${err.message}`,
            ),
          );
      } else {
        this.logger.warn(
          `Staff ${user.id} created without email — invitation email not sent`,
        );
      }
    }

    // 3. Check for existing staff assignment
    const existingStaff = await this.staffRepository.findByClinicAndUser(
      dto.clinicId,
      user.id,
    );
    if (existingStaff) {
      throw new BadRequestException(
        'This user is already staff at this clinic',
      );
    }

    // 4. Create Staff Record
    const staff = await this.staffRepository.create({
      clinicId: dto.clinicId,
      userId: user.id,
      branchId: dto.branchId,
      customRoleId: dto.customRoleId,
      role: dto.role,
      permissions: dto.permissions || [],
      employmentType: dto.employmentType,
      baseSalary: dto.baseSalary,
      hourlyRate: dto.hourlyRate,
      status: staff_status.ACTIVE,
      hiredAt: new Date(),
    });

    // 5. Audit Log (Staff Created)
    if (adminId) {
      await this.logAudit(
        dto.clinicId,
        staff.id,
        adminId,
        'CREATE_STAFF',
        null,
        {
          role: dto.role,
          permissions: dto.permissions,
          baseSalary: dto.baseSalary,
        },
      );
    }

    const result = await this.staffRepository.findOne({
      where: { id: staff.id },
      relations: ['user', 'branch'],
    });

    // 6. Auto-add staff to clinic (and optionally branch) chat channels
    try {
      const participantType = this.mapRoleToParticipantType(dto.role);
      await this.conversationService.addStaffToClinicChat(
        user.id,
        participantType,
        dto.clinicId,
      );
      if (dto.branchId) {
        await this.conversationService.addStaffToBranchChat(
          user.id,
          participantType,
          dto.branchId,
        );
      }
    } catch (err) {
      this.logger.warn(`Failed to add staff to chat channels: ${err.message}`);
    }

    return {
      ...result,
      invitationToken: result.user.invitationToken,
    };
  }

  /** Map staff_role_type to ParticipantType for chat channels */
  private mapRoleToParticipantType(role: string): ParticipantType {
    switch (role) {
      case 'NURSE':
        return ParticipantType.NURSE;
      case 'CLINIC_ADMIN':
        return ParticipantType.ADMIN;
      default:
        return ParticipantType.NURSE;
    }
  }

  private shouldUserBeActiveForStaffStatus(status: staff_status): boolean {
    return status === staff_status.ACTIVE;
  }

  async updateStaff(
    id: string,
    dto: UpdateClinicStaffDto,
    adminId: string,
  ): Promise<any> {
    const staff = await this.findOne(id);

    // Multi-tenant: verify admin belongs to the staff's clinic
    await this.verifyClinicAccess(adminId, staff.clinicId);

    // Prevent self-update (privilege escalation)
    if (staff.userId === adminId) {
      throw new BadRequestException('You cannot modify your own staff record');
    }

    // Block clinicId mutation
    if (dto.clinicId && dto.clinicId !== staff.clinicId) {
      throw new BadRequestException(
        'Cannot transfer staff to a different clinic via update',
      );
    }
    // Strip clinicId from the update to prevent accidental mutation
    delete (dto as any).clinicId;

    const oldValues = {
      role: staff.role,
      permissions: staff.permissions,
      baseSalary: staff.baseSalary,
      branchId: staff.branchId,
      customRoleId: staff.customRoleId,
      status: staff.status,
      userIsActive: staff.user?.isActive,
    };

    // Validate branch if changing
    if (dto.branchId && dto.branchId !== staff.branchId) {
      const branch = await this.branchRepository.findById(dto.branchId);
      if (!branch || branch.clinicId !== staff.clinicId) {
        throw new BadRequestException('Invalid branch for this clinic');
      }
    }

    // Validate custom role if changing
    if (dto.customRoleId && dto.customRoleId !== staff.customRoleId) {
      const role = await this.roleRepository.findById(dto.customRoleId);
      if (!role || role.clinicId !== staff.clinicId) {
        throw new BadRequestException('Invalid custom role for this clinic');
      }
    }

    if (dto.status !== undefined) {
      const shouldBeActive = this.shouldUserBeActiveForStaffStatus(dto.status);
      const shouldClearInvitation =
        shouldBeActive &&
        !!(staff.user?.invitationToken || staff.user?.invitationExpiresAt);

      if (staff.user?.isActive !== shouldBeActive || shouldClearInvitation) {
        await this.userRepository.update(staff.userId, {
          isActive: shouldBeActive,
          ...(shouldBeActive
            ? { invitationToken: null, invitationExpiresAt: null }
            : {}),
        });
      }
    }

    const updatedStaff = await this.staffRepository.update(id, dto);

    // Audit Log (Staff Updated) - Only if sensitive fields changed or admin provided
    if (adminId) {
      const sensitiveFields = [
        'role',
        'permissions',
        'baseSalary',
        'customRoleId',
        'status',
      ];
      const changed = sensitiveFields.filter(
        (f) => dto[f] !== undefined && dto[f] !== staff[f],
      );

      if (changed.length > 0) {
        await this.logAudit(
          staff.clinicId,
          staff.id,
          adminId,
          'UPDATE_STAFF',
          oldValues,
          dto,
        );
      }
    }

    return updatedStaff;
  }

  async findAllByClinic(
    clinicId: string,
    requestingUserId?: string,
    page: number = 1,
    limit: number = 50,
    branchId?: string,
  ): Promise<any> {
    if (requestingUserId) {
      await this.verifyClinicAccess(requestingUserId, clinicId);
    }
    return this.staffRepository.findByClinic(clinicId, page, limit, branchId);
  }

  async findOne(id: string): Promise<any> {
    const staff = await this.staffRepository.findOne({
      where: { id },
      relations: ['user', 'branch'],
    });
    if (!staff) throw new NotFoundException('Staff not found');
    return staff;
  }

  // ==================== Staff Schedule Methods ====================

  async createSchedule(
    dto: CreateStaffScheduleDto,
    adminId?: string,
  ): Promise<any> {
    const staff = await this.findOne(dto.staffId);
    if (adminId) {
      await this.verifyClinicAccess(adminId, staff.clinicId);
      await this.logAudit(
        staff.clinicId,
        staff.id,
        adminId,
        'SCHEDULE_CREATED',
        null,
        dto,
      );
    }
    return this.scheduleRepository.create({
      ...dto,
      staff: staff,
    });
  }

  async getStaffSchedule(staffId: string): Promise<any[]> {
    await this.findOne(staffId); // ensures staff exists
    return this.scheduleRepository.findByStaffId(staffId);
  }

  async updateSchedule(
    scheduleId: string,
    dto: UpdateStaffScheduleDto,
    adminId?: string,
  ): Promise<any> {
    const schedule =
      await this.scheduleRepository.findByIdWithStaff(scheduleId);
    if (!schedule) throw new NotFoundException('Schedule not found');
    if (adminId) {
      await this.verifyClinicAccess(adminId, schedule.staff.clinicId);
      await this.logAudit(
        schedule.staff.clinicId,
        schedule.staffId,
        adminId,
        'SCHEDULE_UPDATED',
        { scheduleId },
        dto,
      );
    }
    return this.scheduleRepository.update(scheduleId, dto);
  }

  async deleteSchedule(scheduleId: string, adminId?: string): Promise<void> {
    const schedule =
      await this.scheduleRepository.findByIdWithStaff(scheduleId);
    if (!schedule) throw new NotFoundException('Schedule not found');
    if (adminId) {
      await this.verifyClinicAccess(adminId, schedule.staff.clinicId);
      await this.logAudit(
        schedule.staff.clinicId,
        schedule.staffId,
        adminId,
        'SCHEDULE_DELETED',
        { scheduleId, dayOfWeek: schedule.dayOfWeek },
        null,
      );
    }
    await this.scheduleRepository.delete(scheduleId);
  }

  async findMyStaffRecord(userId: string, clinicId: string): Promise<any> {
    const staff = await this.staffRepository.findOne({
      where: { userId, clinicId },
      relations: ['user', 'customRole'],
    });
    if (!staff) {
      throw new NotFoundException('Staff record not found for this clinic');
    }
    return staff;
  }

  // ==================== Staff Leave Methods ====================

  async applyForLeave(dto: CreateStaffLeaveDto): Promise<any> {
    const staff = await this.findOne(dto.staffId);
    return this.leaveRepository.create({
      ...dto,
      branchId: dto.branchId || staff.branchId, // Default to staff's primary branch if not specified
      staff: staff,
      status: leave_request_status.PENDING,
    });
  }

  async getStaffLeaves(staffId: string): Promise<any[]> {
    await this.findOne(staffId);
    return this.leaveRepository.findByStaffId(staffId);
  }

  async getPendingLeaves(clinicId: string): Promise<any[]> {
    return this.leaveRepository.findPendingByClinic(clinicId);
  }

  async approveLeave(leaveId: string, approvedById: string): Promise<any> {
    const leave = await this.leaveRepository.findById(leaveId);
    if (!leave) throw new NotFoundException('Leave request not found');

    // Multi-tenant: verify approver belongs to same clinic
    await this.verifyClinicAccess(approvedById, leave.staff.clinicId);

    const result = await this.leaveRepository.update(leaveId, {
      status: leave_request_status.APPROVED,
      approvedById,
    });

    // If leave is current (start <= today <= end), set staff status to ON_LEAVE
    const today = new Date();
    const start = new Date(leave.startDate);
    const end = new Date(leave.endDate);
    if (start <= today && today <= end) {
      await this.staffRepository.update(leave.staffId, {
        status: staff_status.ON_LEAVE,
      });
    }

    // Audit Log (Leave Approved)
    await this.logAudit(
      leave.staff.clinicId,
      leave.staffId,
      approvedById,
      'LEAVE_APPROVED',
      { status: leave_request_status.PENDING },
      { status: leave_request_status.APPROVED },
    );

    return result;
  }

  /**
   * Call this method (e.g. from a scheduled job) to revert staff status to ACTIVE
   * if their ON_LEAVE period has ended and there are no other current approved leaves.
   */
  async revertStaffStatusIfLeaveEnded(staffId: string): Promise<void> {
    const staff = await this.staffRepository.findOne({
      where: { id: staffId },
    });
    if (!staff) return;
    if (staff.status !== staff_status.ON_LEAVE) return;
    // Find all approved leaves for this staff
    const leaves = await this.leaveRepository.findByStaffId(staffId);
    const today = new Date();
    const hasCurrentLeave = leaves.some(
      (lv) =>
        lv.status === leave_request_status.APPROVED &&
        new Date(lv.startDate) <= today &&
        today <= new Date(lv.endDate),
    );
    if (!hasCurrentLeave) {
      await this.staffRepository.update(staffId, {
        status: staff_status.ACTIVE,
      });
    }
  }

  async rejectLeave(
    leaveId: string,
    approvedById: string,
    dto: UpdateStaffLeaveStatusDto,
  ): Promise<any> {
    const leave = await this.leaveRepository.findById(leaveId);
    if (!leave) throw new NotFoundException('Leave request not found');

    // Multi-tenant: verify rejector belongs to same clinic
    await this.verifyClinicAccess(approvedById, leave.staff.clinicId);

    const result = await this.leaveRepository.update(leaveId, {
      status: leave_request_status.REJECTED,
      approvedById,
      rejectionReason: dto.rejectionReason,
    });

    // Audit Log (Leave Rejected)
    await this.logAudit(
      leave.staff.clinicId,
      leave.staffId,
      approvedById,
      'LEAVE_REJECTED',
      { status: leave_request_status.PENDING },
      { status: leave_request_status.REJECTED, reason: dto.rejectionReason },
    );

    return result;
  }

  async removeStaff(id: string, adminId: string): Promise<any> {
    const staff = await this.staffRepository.findOne({
      where: { id },
      relations: ['user'],
    });
    if (!staff) throw new NotFoundException('Staff not found');

    // Multi-tenant: verify admin belongs to same clinic
    await this.verifyClinicAccess(adminId, staff.clinicId);

    // Prevent self-deactivation
    if (staff.userId === adminId) {
      throw new BadRequestException('You cannot deactivate your own account');
    }

    if (staff.user?.isActive) {
      await this.userRepository.update(staff.userId, { isActive: false });
    }

    const result = await this.staffRepository.update(id, {
      status: staff_status.INACTIVE,
    });

    if (adminId) {
      await this.logAudit(
        staff.clinicId,
        staff.id,
        adminId,
        'STAFF_DEACTIVATED',
        { status: staff.status },
        { status: staff_status.INACTIVE },
      );
    }
    return result;
  }

  // ==================== Onboarding / Invitation ====================

  async claimInvitation(dto: ClaimInvitationDto): Promise<any> {
    const user = await this.userRepository.findByInvitationToken(dto.token);
    if (!user) {
      throw new BadRequestException('Invalid or expired invitation token');
    }

    if (user.invitationExpiresAt && user.invitationExpiresAt < new Date()) {
      throw new BadRequestException('Invitation token has expired');
    }

    // Complete profile — staff must have both phone + email for OTP login
    if (dto.firstName) user.firstName = dto.firstName;
    if (dto.lastName) user.lastName = dto.lastName;
    if (dto.phoneNumber) user.phoneNumber = dto.phoneNumber;
    if (dto.email) user.email = dto.email;

    // Audit: track invitation claim
    const staffRecords = await this.staffRepository.findByUser(user.id);
    for (const staff of staffRecords) {
      await this.logAudit(
        staff.clinicId,
        staff.id,
        user.id,
        'INVITATION_CLAIMED',
        { isActive: false },
        { isActive: true },
      );
    }

    // Validate: after claiming, user must have phone + email for OTP login
    if (!user.phoneNumber) {
      throw new BadRequestException(
        'Phone number is required to activate your account. Please provide your phone number.',
      );
    }
    if (!user.email) {
      throw new BadRequestException(
        'Email is required to activate your account. Please provide your email address.',
      );
    }

    // Activate user and clear invitation token
    user.isActive = true;
    user.invitationToken = null;
    user.invitationExpiresAt = null;

    const savedUser = await this.userRepository.save(user);

    // Return sanitized user info
    const { otp, invitationToken, invitationExpiresAt, ...safeUser } =
      savedUser as any;
    return safeUser;
  }

  async getInvitationDetails(token: string): Promise<any> {
    const user = await this.userRepository.findByInvitationToken(token);
    if (!user) {
      throw new BadRequestException('Invalid or expired invitation token');
    }

    if (user.invitationExpiresAt && user.invitationExpiresAt < new Date()) {
      throw new BadRequestException('Invitation token has expired');
    }

    return {
      firstName: user.firstName,
      lastName: user.lastName,
      phoneNumber: user.phoneNumber,
      email: user.email,
    };
  }

  async activateStaff(staffId: string, adminId: string): Promise<any> {
    const staff = await this.staffRepository.findOne({
      where: { id: staffId },
      relations: ['user'],
    });
    if (!staff) throw new NotFoundException('Staff not found');

    // Multi-tenant: verify admin belongs to same clinic
    await this.verifyClinicAccess(adminId, staff.clinicId);

    const user = staff.user;
    const needsUserActivation = !user.isActive;
    const needsStaffActivation = staff.status !== staff_status.ACTIVE;

    if (!needsUserActivation && !needsStaffActivation) {
      throw new BadRequestException('This staff member is already active');
    }

    if (needsUserActivation) {
      // Manual activation — clear invitation token and activate account
      user.isActive = true;
      user.invitationToken = null;
      user.invitationExpiresAt = null;
      await this.userRepository.save(user);
    }

    // Ensure staff status is ACTIVE as well
    if (needsStaffActivation) {
      await this.staffRepository.update(staffId, {
        status: staff_status.ACTIVE,
      });
    }

    if (adminId) {
      await this.logAudit(
        staff.clinicId,
        staff.id,
        adminId,
        'STAFF_ACTIVATED',
        { isActive: false },
        { isActive: true },
      );
    }

    return { message: 'Staff member activated successfully' };
  }

  async resendInvitation(staffId: string, adminId: string): Promise<any> {
    const staff = await this.staffRepository.findOne({
      where: { id: staffId },
      relations: ['user'],
    });
    if (!staff) throw new NotFoundException('Staff not found');

    // Multi-tenant: verify admin belongs to same clinic
    await this.verifyClinicAccess(adminId, staff.clinicId);

    const user = staff.user;
    if (user.isActive) {
      throw new BadRequestException(
        'This staff member is already active — no invitation needed',
      );
    }

    // Generate new invitation token with 7-day expiry
    const invitationToken = nanoid(32);
    const invitationExpiresAt = new Date();
    invitationExpiresAt.setDate(invitationExpiresAt.getDate() + 7);

    user.invitationToken = invitationToken;
    user.invitationExpiresAt = invitationExpiresAt;
    await this.userRepository.save(user);

    // Send invitation email (non-blocking)
    if (user.email) {
      const staffName =
        `${user.firstName ?? ''} ${user.lastName ?? ''}`.trim() || 'Membre';
      this.otpService
        .sendInvitationEmail(user.email, staffName, invitationToken)
        .catch((err) =>
          this.logger.error(
            `Failed to resend invitation email to ${user.email}: ${err.message}`,
          ),
        );
    }

    this.logger.log(
      `Resent invitation for staff ${staffId}, new token generated`,
    );

    if (adminId) {
      await this.logAudit(
        staff.clinicId,
        staff.id,
        adminId,
        'INVITATION_RESENT',
        null,
        { invitationToken },
      );
    }

    return {
      invitationToken,
      name: `${user.firstName} ${user.lastName}`,
    };
  }

  // ==================== Coverage Analysis ====================

  async checkStaffCoverage(
    clinicId: string,
    date: string,
    startTime: string,
    endTime: string,
    branchId?: string,
    requestingUserId?: string,
  ): Promise<any> {
    if (requestingUserId) {
      await this.verifyClinicAccess(requestingUserId, clinicId);
    }
    const searchDate = new Date(date);
    const dayOfWeek = searchDate.getDay(); // 0-6 (Sunday-Saturday)
    const days = [
      'SUNDAY',
      'MONDAY',
      'TUESDAY',
      'WEDNESDAY',
      'THURSDAY',
      'FRIDAY',
      'SATURDAY',
    ];
    const dayName = days[dayOfWeek];

    // 1. Get all active staff for the clinic/branch
    const allStaff = await this.staffRepository.find({
      where: {
        clinicId,
        status: staff_status.ACTIVE,
        ...(branchId && { branchId }),
      },
      relations: ['user', 'schedules', 'leaves'],
    });

    const coverage = allStaff.map((staff) => {
      // Check if they are scheduled for this day/time
      const hasShift = staff.schedules.some(
        (s) =>
          s.dayOfWeek === dayName &&
          s.startTime <= startTime &&
          s.endTime >= endTime,
      );

      // Check if they are on leave
      const onLeave = staff.leaves.some(
        (l) =>
          l.status === leave_request_status.APPROVED &&
          new Date(l.startDate) <= searchDate &&
          new Date(l.endDate) >= searchDate,
      );

      return {
        staffId: staff.id,
        name: `${staff.user.firstName} ${staff.user.lastName}`,
        role: staff.role,
        isAvailable: hasShift && !onLeave,
        reason: !hasShift
          ? 'Not scheduled'
          : onLeave
            ? 'On approved leave'
            : null,
      };
    });

    return {
      date,
      timeRange: `${startTime} - ${endTime}`,
      totalStaff: allStaff.length,
      availableCount: coverage.filter((c) => c.isAvailable).length,
      coverage,
    };
  }

  // ==================== Custom Clinic Roles Methods ====================

  async createRole(
    clinicId: string,
    dto: CreateClinicRoleDto,
    adminId: string,
  ): Promise<any> {
    // Multi-tenant: verify admin belongs to this clinic
    await this.verifyClinicAccess(adminId, clinicId);
    const role = await this.roleRepository.create({
      clinicId,
      name: dto.name,
      permissions: dto.permissions || [],
    });

    if (adminId) {
      await this.logAudit(clinicId, null, adminId, 'ROLE_CREATED', null, {
        name: dto.name,
        permissions: dto.permissions,
      });
    }
    return role;
  }

  async getRolesByClinic(clinicId: string): Promise<any[]> {
    return this.roleRepository.findAllByClinic(clinicId);
  }

  async getRoleById(id: string): Promise<any> {
    const role = await this.roleRepository.findById(id);
    if (!role) {
      throw new NotFoundException('Clinic role not found');
    }
    return role;
  }

  async updateRole(
    id: string,
    dto: UpdateClinicRoleDto,
    adminId: string,
  ): Promise<any> {
    const role = await this.getRoleById(id);

    // Multi-tenant: verify admin belongs to same clinic as the role
    await this.verifyClinicAccess(adminId, role.clinicId);
    const oldValues = { name: role.name, permissions: role.permissions };

    const updatedRole = await this.roleRepository.update(id, dto);

    if (adminId) {
      await this.logAudit(
        role.clinicId,
        null,
        adminId,
        'ROLE_UPDATED',
        oldValues,
        dto,
      );
    }
    return updatedRole;
  }

  async deleteRole(id: string, adminId: string): Promise<void> {
    const role = await this.getRoleById(id);

    // Multi-tenant: verify admin belongs to same clinic as the role
    await this.verifyClinicAccess(adminId, role.clinicId);

    await this.roleRepository.delete(id);

    if (adminId) {
      await this.logAudit(
        role.clinicId,
        null,
        adminId,
        'ROLE_DELETED',
        { name: role.name },
        null,
      );
    }
  }

  // ==================== Audit Log Retrieval Methods ====================

  async getAuditLogsByClinic(
    clinicId: string,
    requestingUserId: string,
  ): Promise<any[]> {
    await this.verifyClinicAccess(requestingUserId, clinicId);
    return this.auditRepository.findByClinic(clinicId);
  }

  async getAuditLogsByStaff(staffId: string): Promise<any[]> {
    return this.auditRepository.findByStaff(staffId);
  }
}
