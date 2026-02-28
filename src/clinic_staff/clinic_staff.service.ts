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
import { staff_status, role_type, ParticipantType, leave_request_status } from 'src/common/enum/all.enum';
import { UserEntity } from 'src/user/entity/user.entity';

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
  ) {}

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

  async createStaff(dto: CreateClinicStaffDto, adminId?: string): Promise<any> {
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

      // TODO: In a production app, trigger NotificationService here
      // For now, we log the token for testing/seed purposes
      this.logger.debug(`Invitation token for ${user.email}: ${invitationToken}`);
    }

    // 3. Check for existing staff assignment
    const existingStaff = await this.staffRepository.findByClinicAndUser(
      dto.clinicId,
      user.id,
    );
    if (existingStaff) {
      throw new BadRequestException('This user is already staff at this clinic');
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
        { role: dto.role, permissions: dto.permissions, baseSalary: dto.baseSalary },
      );
    }

    const result = await this.staffRepository.findOne({
      where: { id: staff.id },
      relations: ['user', 'branch']
    });

    return {
      ...result,
      invitationToken: result.user.invitationToken,
    };
  }

  async updateStaff(id: string, dto: UpdateClinicStaffDto, adminId?: string): Promise<any> {
    const staff = await this.findOne(id);
    const oldValues = {
      role: staff.role,
      permissions: staff.permissions,
      baseSalary: staff.baseSalary,
      branchId: staff.branchId,
      customRoleId: staff.customRoleId,
      status: staff.status,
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

    const updatedStaff = await this.staffRepository.update(id, dto);

    // Audit Log (Staff Updated) - Only if sensitive fields changed or admin provided
    if (adminId) {
      const sensitiveFields = ['role', 'permissions', 'baseSalary', 'customRoleId', 'status'];
      const changed = sensitiveFields.filter(f => dto[f] !== undefined && dto[f] !== staff[f]);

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

  async findAllByClinic(clinicId: string): Promise<any[]> {
    return this.staffRepository.findByClinic(clinicId);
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

  async createSchedule(dto: CreateStaffScheduleDto): Promise<any> {
    const staff = await this.findOne(dto.staffId);
    return this.scheduleRepository.create({
      ...dto,
      staff: staff,
    });
  }

  async getStaffSchedule(staffId: string): Promise<any[]> {
    await this.findOne(staffId); // ensures staff exists
    return this.scheduleRepository.findByStaffId(staffId);
  }

  async updateSchedule(scheduleId: string, dto: UpdateStaffScheduleDto): Promise<any> {
    return this.scheduleRepository.update(scheduleId, dto);
  }

  async deleteSchedule(scheduleId: string): Promise<void> {
    await this.scheduleRepository.delete(scheduleId);
  }

  // ==================== Staff Leave Methods ====================

  async applyForLeave(dto: CreateStaffLeaveDto): Promise<any> {
    const staff = await this.findOne(dto.staffId);
    return this.leaveRepository.create({
      ...dto,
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

    const result = await this.leaveRepository.update(leaveId, {
      status: leave_request_status.APPROVED,
      approvedById,
    });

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

  async rejectLeave(leaveId: string, approvedById: string, dto: UpdateStaffLeaveStatusDto): Promise<any> {
    const leave = await this.leaveRepository.findById(leaveId);
    if (!leave) throw new NotFoundException('Leave request not found');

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

  async removeStaff(id: string, adminId?: string): Promise<any> {
    const staff = await this.staffRepository.findOne({ where: { id } });
    if (!staff) throw new NotFoundException('Staff not found');

    const result = await this.staffRepository.update(id, { status: staff_status.INACTIVE });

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

    // Update user: activate, set password (hash it!), clear token
    // Assuming userRepository has a way to handle password updates
    // For this prototype, we'll just update the user record
    user.isActive = true;
    user.invitationToken = null;
    user.invitationExpiresAt = null;
    if (dto.firstName) user.firstName = dto.firstName;
    if (dto.lastName) user.lastName = dto.lastName;

    // TODO: In a real app, hash the password here before saving
    // user.password = await bcrypt.hash(dto.password, 10);

    return this.userRepository.save(user);
  }

  // ==================== Coverage Analysis ====================

  async checkStaffCoverage(
    clinicId: string,
    date: string,
    startTime: string,
    endTime: string,
    branchId?: string,
  ): Promise<any> {
    const searchDate = new Date(date);
    const dayOfWeek = searchDate.getDay(); // 0-6 (Sunday-Saturday)
    const days = ['SUNDAY', 'MONDAY', 'TUESDAY', 'WEDNESDAY', 'THURSDAY', 'FRIDAY', 'SATURDAY'];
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

    const coverage = allStaff.map(staff => {
      // Check if they are scheduled for this day/time
      const hasShift = staff.schedules.some(s =>
        s.dayOfWeek === dayName &&
        s.startTime <= startTime &&
        s.endTime >= endTime
      );

      // Check if they are on leave
      const onLeave = staff.leaves.some(l =>
        l.status === leave_request_status.APPROVED &&
        new Date(l.startDate) <= searchDate &&
        new Date(l.endDate) >= searchDate
      );

      return {
        staffId: staff.id,
        name: `${staff.user.firstName} ${staff.user.lastName}`,
        role: staff.role,
        isAvailable: hasShift && !onLeave,
        reason: !hasShift ? 'Not scheduled' : (onLeave ? 'On approved leave' : null),
      };
    });

    return {
      date,
      timeRange: `${startTime} - ${endTime}`,
      totalStaff: allStaff.length,
      availableCount: coverage.filter(c => c.isAvailable).length,
      coverage,
    };
  }

  // ==================== Custom Clinic Roles Methods ====================

  async createRole(clinicId: string, dto: CreateClinicRoleDto, adminId?: string): Promise<any> {
    const role = await this.roleRepository.create({
      clinicId,
      name: dto.name,
      permissions: dto.permissions || [],
    });

    if (adminId) {
      await this.logAudit(
        clinicId,
        null,
        adminId,
        'ROLE_CREATED',
        null,
        { name: dto.name, permissions: dto.permissions },
      );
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

  async updateRole(id: string, dto: UpdateClinicRoleDto, adminId?: string): Promise<any> {
    const role = await this.getRoleById(id);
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

  async deleteRole(id: string, adminId?: string): Promise<void> {
    const role = await this.getRoleById(id);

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
}
