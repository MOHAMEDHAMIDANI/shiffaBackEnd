import { ensurePatientProfile } from 'src/patient/ensure-patient-profile';
import {
  Injectable,
  NotFoundException,
  BadRequestException,
  ForbiddenException,
  Logger,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { EventEmitter2, OnEvent } from '@nestjs/event-emitter';
import {
  DEFAULT_ANNUAL_LEAVE_DAYS,
  MAX_LEAVE_CREDIT_BALANCE,
  getAnniversaryRenewalCycle,
} from 'src/common/constants/leave.constants';
import { NotificationChannel } from 'src/common/enum/all.enum';
import { ClinicStaffRepository } from './clinic_staff.repository';
import { StaffScheduleRepository } from './staff_schedule.repository';
import { StaffLeaveRepository } from './staff_leave.repository';
import { StaffLeaveCreditRepository } from './staff_leave_credit.repository';
import { StaffLeaveCreditType } from './entity/staff_leave_credit.entity';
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
  staff_permission,
  staff_role_type,
} from 'src/common/enum/all.enum';
import { UserEntity } from 'src/user/entity/user.entity';
import { ClinicOwnerRepository } from 'src/clinic_owner/clinic_owner.repository';
import { StaffBranchAssociationRepository } from './staff_branch_association.repository';
import { SubscriptionLifecycleService } from 'src/subscription/subscription-lifecycle.service';
import {
  STAFF_PERMISSION_CATALOG,
  filterPermissionsByPlan,
  getAssignablePermissionsForPlan,
  getEffectiveStaffPermissions,
  PROMOTABLE_STAFF_ROLES,
} from 'src/common/permissions/staff-permission-catalog';
import { ClinicStaffEntity } from './entity/clinic_staff.entity';
import { ClinicEntity } from 'src/clinic/entity/clinic.entity';
import {
  FACILITY_ROLE_AFFINITY,
  isRoleAllowedInFacility,
  getRequiredDepartmentType,
} from 'src/common/constants/role-affinity.map';

@Injectable()
export class ClinicStaffService {
  private readonly logger = new Logger(ClinicStaffService.name);

  constructor(
    private readonly staffRepository: ClinicStaffRepository,
    private readonly scheduleRepository: StaffScheduleRepository,
    private readonly leaveRepository: StaffLeaveRepository,
    private readonly leaveCreditRepository: StaffLeaveCreditRepository,
    private readonly roleRepository: ClinicRoleRepository,
    private readonly userRepository: UserRepository,
    private readonly branchRepository: ClinicBranchRepository,
    private readonly conversationService: ConversationService,
    private readonly otpService: OtpService,
    private readonly auditRepository: ClinicStaffAuditLogRepository,
    private readonly clinicOwnerRepository: ClinicOwnerRepository,
    private readonly staffBranchAssociationRepository: StaffBranchAssociationRepository,
    private readonly subscriptionService: SubscriptionLifecycleService,
    @InjectRepository(ClinicEntity)
    private readonly clinicRepo: Repository<ClinicEntity>,
    private readonly eventEmitter: EventEmitter2,
  ) {}

  private async getPlanFeatures(
    clinicId: string,
  ): Promise<Record<string, boolean>> {
    const plan = await this.subscriptionService.resolveEffectivePlan(clinicId);
    return plan?.features ?? {};
  }

  private async sanitizePermissions(
    clinicId: string,
    permissions?: staff_permission[],
  ): Promise<staff_permission[]> {
    const features = await this.getPlanFeatures(clinicId);
    return filterPermissionsByPlan(permissions, features);
  }

  /**
   * Branches the admin may assign (owner: all owned branches; staff admin: their clinic branches).
   */
  private async resolveAdminBranchMap(
    adminId: string,
  ): Promise<Map<string, string>> {
    const map = new Map<string, string>();

    const owner = await this.clinicOwnerRepository.findOneById(adminId);
    if (owner?.clinics?.length) {
      for (const clinic of owner.clinics) {
        for (const branch of clinic.branches ?? []) {
          map.set(branch.id, clinic.id);
        }
      }
      return map;
    }

    const staffRecords = await this.staffRepository.findByUser(adminId);
    for (const record of staffRecords) {
      if (record.status !== staff_status.ACTIVE) continue;
      const branches = await this.branchRepository.findActiveByClinicId(
        record.clinicId,
      );
      for (const branch of branches) {
        map.set(branch.id, record.clinicId);
      }
    }
    return map;
  }

  private async resolveBranchAssignment(
    adminId: string,
    dto: {
      branchId?: string;
      branchIds?: string[];
      allBranches?: boolean;
      homeClinicId: string;
    },
  ): Promise<{
    primaryBranchId: string | null;
    branchIds: string[];
    allBranches: boolean;
    homeClinicId: string;
  }> {
    if (dto.allBranches) {
      return {
        primaryBranchId: null,
        branchIds: [],
        allBranches: true,
        homeClinicId: dto.homeClinicId,
      };
    }

    let branchIds: string[];
    if (dto.branchIds !== undefined) {
      branchIds = [...new Set(dto.branchIds)];
    } else if (dto.branchId) {
      branchIds = [dto.branchId];
    } else {
      branchIds = [];
    }

    const allowedBranches = await this.resolveAdminBranchMap(adminId);

    for (const id of branchIds) {
      if (!allowedBranches.has(id)) {
        throw new BadRequestException(
          'Selected branch is not available for assignment',
        );
      }
    }

    let homeClinicId = dto.homeClinicId;
    const primaryBranchId = branchIds[0] ?? null;
    if (primaryBranchId) {
      const primaryClinicId = allowedBranches.get(primaryBranchId);
      if (primaryClinicId) {
        homeClinicId = primaryClinicId;
      }
    }

    return {
      primaryBranchId,
      branchIds,
      allBranches: false,
      homeClinicId,
    };
  }

  private async syncStaffBranchAssociations(
    staffId: string,
    branchIds: string[],
    allBranches: boolean,
  ): Promise<void> {
    if (allBranches) {
      await this.staffBranchAssociationRepository.replaceStaffAssociations(
        staffId,
        [],
      );
      return;
    }
    await this.staffBranchAssociationRepository.replaceStaffAssociations(
      staffId,
      branchIds,
    );
  }

  private async enrichStaffRecord(staff: ClinicStaffEntity): Promise<any> {
    const associations =
      await this.staffBranchAssociationRepository.findByStaffId(staff.id);
    const branchIds = [
      ...new Set([
        ...(staff.branchId ? [staff.branchId] : []),
        ...associations.map((a) => a.branchId).filter(Boolean),
      ]),
    ];
    const isClinicWide = !staff.branchId && associations.length === 0;
    const features = await this.getPlanFeatures(staff.clinicId);
    const effectivePermissions = filterPermissionsByPlan(
      getEffectiveStaffPermissions(staff),
      features,
    );
    return {
      ...staff,
      branchIds,
      associations,
      isClinicWide,
      effectivePermissions,
    };
  }

  async getAssignablePermissions(clinicId: string, requestingUserId: string) {
    await this.verifyClinicAccess(requestingUserId, clinicId);
    const features = await this.getPlanFeatures(clinicId);
    const permissions = getAssignablePermissionsForPlan(features);
    return {
      permissions,
      catalog: STAFF_PERMISSION_CATALOG.filter((entry) =>
        permissions.includes(entry.permission),
      ),
      planFeatures: features,
    };
  }

  // ==================== Multi-Tenant Isolation Helper ====================

  /**
   * Owner of this facility: directly (owner_id), through facility_ownership, or as owner of
   * the parent facility — a department (lab / radiology / pharmacy of a clinic) has no
   * owner_id of its own.
   */
  private async ownsFacilityOrParent(userId: string, clinicId: string): Promise<boolean> {
    const rows = await this.clinicRepo.query(
      `SELECT 1 FROM clinic c
         LEFT JOIN clinic p ON p.id = c.parent_clinic_id AND p.deleted_at IS NULL
        WHERE c.id = $2 AND c.deleted_at IS NULL
          AND (
            EXISTS (SELECT 1 FROM clinic_owner co WHERE co.user_id = $1 AND co.id IN (c.owner_id, p.owner_id))
            OR EXISTS (SELECT 1 FROM facility_ownership fo
                        WHERE fo.user_id = $1 AND fo.is_active AND fo.clinic_id IN (c.id, p.id))
          )
        LIMIT 1`,
      [userId, clinicId],
    );
    return rows.length > 0;
  }

  /**
   * Verify that the requesting user belongs to the specified clinic
   * (either as an owner or as active staff). Throws BadRequestException if not.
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

    if (await this.ownsFacilityOrParent(userId, clinicId)) return;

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

    // ── Phase A.2: Role-Affinity Guard ────────────────────────────────────────
    // Reject staff assignments whose role does not match the facility type.
    // e.g. a Pharmacist cannot be assigned to a CLINIC facility.
    const clinic = await this.clinicRepo.findOne({
      where: { id: dto.clinicId },
      select: ['id', 'facilityType'],
    });
    if (!clinic) throw new NotFoundException('Clinic not found');

    if (!isRoleAllowedInFacility(dto.role as any, clinic.facilityType)) {
      const allowed = FACILITY_ROLE_AFFINITY[clinic.facilityType] ?? [];
      throw new ForbiddenException(
        `Role "${dto.role}" is not permitted for a ${clinic.facilityType} facility. ` +
          `Allowed roles: ${allowed.join(', ')}`,
      );
    }
    // ─────────────────────────────────────────────────────────────────────────

    const branchAssignment = await this.resolveBranchAssignment(adminId, {
      branchId: dto.branchId,
      branchIds: dto.branchIds,
      allBranches: dto.allBranches,
      homeClinicId: dto.clinicId,
    });
    const sanitizedPermissions = await this.sanitizePermissions(
      dto.clinicId,
      dto.permissions,
    );

    // 1b. Verify custom role if provided
    if (dto.customRoleId) {
      const role = await this.roleRepository.findById(dto.customRoleId);
      if (!role || role.clinicId !== dto.clinicId) {
        throw new BadRequestException('Invalid custom role for this clinic');
      }
    }

    // 2. Find or create User
    let user: UserEntity;
    // Set only when a new account is invited here (the column is hidden from normal reads,
    // so it must be returned from this variable, never from a reloaded user)
    let newInvitationToken: string | null = null;
    if (dto.email || dto.phoneNumber) {
      const identifier = dto.email || dto.phoneNumber;
      user = await this.userRepository.findByEmailOrPhone(identifier);
    }

    // The owner of this facility is not added as its staff (he already has every right;
    // a staff row would show him a second, narrower entry in the switcher).
    if (user) {
      const [owns] = await this.clinicRepo.manager.query(
        `SELECT 1 FROM facility_ownership fo JOIN clinic c ON c.id = $2
          WHERE fo.user_id = $1 AND fo.is_active = true AND fo.clinic_id IN (c.id, c.parent_clinic_id)
         UNION ALL
         SELECT 1 FROM clinic c JOIN clinic_owner co ON co.id = c.owner_id WHERE c.id = $2 AND co.user_id = $1
         LIMIT 1`,
        [user.id, dto.clinicId],
      );
      if (owns) {
        throw new BadRequestException({
          code: 'STAFF_IS_OWNER',
          message: 'This person owns the facility: no need to add them as staff',
        });
      }
    }

    if (!user) {
      // Map staff role to global user role
      let globalRole = role_type.USER;
      if (Object.values(role_type).includes(dto.role as any)) {
        globalRole = dto.role as any;
      }

      // Generate invitation token
      const invitationToken = nanoid(32);
      newInvitationToken = invitationToken;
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
    } else {
      // Existing generic accounts become clinic staff — align global role for JWT/RBAC.
      const genericRoles = new Set([role_type.USER, role_type.PATIENT]);
      if (
        genericRoles.has(user.role) &&
        PROMOTABLE_STAFF_ROLES.has(dto.role as string)
      ) {
        await this.userRepository.update(user.id, {
          role: dto.role as unknown as role_type,
        });
        user.role = dto.role as unknown as role_type;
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
      clinicId: branchAssignment.homeClinicId,
      userId: user.id,
      branchId: branchAssignment.allBranches
        ? null
        : branchAssignment.primaryBranchId,
      customRoleId: dto.customRoleId,
      role: dto.role,
      permissions: sanitizedPermissions,
      employmentType: dto.employmentType,
      baseSalary: dto.baseSalary,
      hourlyRate: dto.hourlyRate,
      status: staff_status.ACTIVE,
      hiredAt: new Date(),
    });

    await this.syncStaffBranchAssociations(
      staff.id,
      branchAssignment.branchIds,
      branchAssignment.allBranches,
    );

    // 🏥 ERP: Allocate default annual leave credit on onboarding (30 days)
    try {
      await this.addLeaveCredits(
        staff.id,
        DEFAULT_ANNUAL_LEAVE_DAYS,
        'Allocation initiale de congés (ERP Onboarding)',
        adminId,
        StaffLeaveCreditType.GRANT,
      );
    } catch (creditErr) {
      this.logger.error(
        `Failed to assign initial leave credits to staff ${staff.id}: ${creditErr.message}`,
      );
    }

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
      const chatBranchIds = branchAssignment.allBranches
        ? []
        : branchAssignment.branchIds.length
          ? branchAssignment.branchIds
          : branchAssignment.primaryBranchId
            ? [branchAssignment.primaryBranchId]
            : [];
      for (const bId of chatBranchIds) {
        await this.conversationService.addStaffToBranchChat(
          user.id,
          participantType,
          bId,
        );
      }
    } catch (err) {
      this.logger.warn(`Failed to add staff to chat channels: ${err.message}`);
    }

    return {
      ...(await this.enrichStaffRecord(result)),
      invitationToken: newInvitationToken,
      // already had a Shiffa account: no link to claim, they see the facility at sign-in
      existingAccount: !newInvitationToken,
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

    // ── clinicId mutation rules ──────────────────────────────────────────────
    // Department-role reassignment: a PHARMACIST moving from one Pharmacy dept
    // to another is allowed IF the target is a valid child of the same parent.
    // Full cross-tenant transfers (to a completely different owner's clinic) are
    // still blocked — those must go through a deactivate + re-invite flow.
    if (dto.clinicId && dto.clinicId !== staff.clinicId) {
      const targetClinic = await this.clinicRepo.findOne({
        where: { id: dto.clinicId },
      });

      if (!targetClinic) {
        throw new BadRequestException('Target department/clinic not found');
      }

      const currentClinic = await this.clinicRepo.findOne({
        where: { id: staff.clinicId },
      });

      const effectiveRole = dto.role ?? staff.role;
      const parentFacilityType = currentClinic?.facilityType as any;
      const requiredDeptType = getRequiredDepartmentType(
        effectiveRole as any,
        parentFacilityType,
      );

      if (requiredDeptType) {
        // This is a department-role reassignment — target must be a child dept of the same parent
        const sameParent =
          targetClinic.parentClinicId === staff.clinicId ||
          (currentClinic?.parentClinicId &&
            targetClinic.parentClinicId === currentClinic.parentClinicId);

        if (!sameParent) {
          throw new BadRequestException(
            `Cannot transfer ${effectiveRole} to a clinic outside the same organization`,
          );
        }
        if (targetClinic.facilityType !== requiredDeptType) {
          throw new BadRequestException(
            `${effectiveRole} can only be assigned to a ${requiredDeptType} facility, ` +
              `but the target is a ${targetClinic.facilityType}`,
          );
        }
        // Allow the transfer by not deleting dto.clinicId below
      } else {
        // Not a department-role — block the cross-clinic move entirely
        throw new BadRequestException(
          'Cannot transfer staff to a different clinic via update. Deactivate and re-invite instead.',
        );
      }
    } else {
      // No clinicId change — strip it to prevent accidental mutation
      delete (dto as any).clinicId;
    }

    // ── Role-change validation ───────────────────────────────────────────────
    // If role is being changed to a department-specific role, and the current
    // facility is a CLINIC, the admin MUST also supply a valid target clinicId
    // pointing at the correct child department type.
    if (dto.role && dto.role !== staff.role) {
      const currentClinicForRoleCheck = await this.clinicRepo.findOne({
        where: { id: staff.clinicId },
      });
      const parentType = currentClinicForRoleCheck?.facilityType as any;
      const requiredType = getRequiredDepartmentType(
        dto.role as any,
        parentType,
      );
      if (requiredType) {
        // After the block above, dto.clinicId is the target dept or undefined
        const targetId = (dto as any).clinicId ?? staff.clinicId;
        const targetClinicForRole = await this.clinicRepo.findOne({
          where: { id: targetId },
        });
        if (
          !targetClinicForRole ||
          targetClinicForRole.facilityType !== requiredType
        ) {
          throw new BadRequestException(
            `Changing role to ${dto.role} requires reassignment to a ${requiredType} department. ` +
              `Please supply a valid target department id.`,
          );
        }
      }
    }

    const oldValues = {
      role: staff.role,
      permissions: staff.permissions,
      baseSalary: staff.baseSalary,
      branchId: staff.branchId,
      customRoleId: staff.customRoleId,
      status: staff.status,
      userIsActive: staff.user?.isActive,
    };

    let branchAssignment: {
      primaryBranchId: string | null;
      branchIds: string[];
      allBranches: boolean;
      homeClinicId: string;
    } | null = null;
    if (
      dto.branchId !== undefined ||
      dto.branchIds !== undefined ||
      dto.allBranches !== undefined
    ) {
      branchAssignment = await this.resolveBranchAssignment(adminId, {
        branchId:
          dto.branchIds !== undefined
            ? undefined
            : (dto.branchId ?? staff.branchId),
        branchIds: dto.branchIds,
        allBranches: dto.allBranches,
        homeClinicId: staff.clinicId,
      });
      dto.branchId = branchAssignment.allBranches
        ? null
        : branchAssignment.primaryBranchId;
    }

    if (dto.permissions !== undefined) {
      dto.permissions = await this.sanitizePermissions(
        staff.clinicId,
        dto.permissions,
      );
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

    const {
      branchIds: _branchIds,
      allBranches: _allBranches,
      ...staffUpdate
    } = dto as UpdateClinicStaffDto & {
      branchIds?: string[];
      allBranches?: boolean;
    };

    if (branchAssignment && branchAssignment.homeClinicId !== staff.clinicId) {
      staffUpdate.clinicId = branchAssignment.homeClinicId;
      if (staff.customRoleId) {
        const role = await this.roleRepository.findById(staff.customRoleId);
        if (!role || role.clinicId !== branchAssignment.homeClinicId) {
          staffUpdate.customRoleId = null;
        }
      }
    }

    const updatedStaff = await this.staffRepository.update(id, staffUpdate);

    if (branchAssignment) {
      await this.syncStaffBranchAssociations(
        id,
        branchAssignment.branchIds,
        branchAssignment.allBranches,
      );

      // Auto-add staff to branch chat channels
      try {
        const participantType = this.mapRoleToParticipantType(
          dto.role || staff.role,
        );
        const chatBranchIds = branchAssignment.allBranches
          ? []
          : branchAssignment.branchIds.length
            ? branchAssignment.branchIds
            : branchAssignment.primaryBranchId
              ? [branchAssignment.primaryBranchId]
              : [];
        for (const bId of chatBranchIds) {
          await this.conversationService.addStaffToBranchChat(
            staff.userId,
            participantType,
            bId,
          );
        }
      } catch (err) {
        this.logger.warn(
          `Failed to add staff to chat channels: ${err.message}`,
        );
      }
    }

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

    return this.enrichStaffRecord(updatedStaff);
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
    const result = await this.staffRepository.findByClinic(
      clinicId,
      page,
      limit,
      branchId,
    );
    result.data = await Promise.all(
      result.data.map((s) => this.enrichStaffRecord(s)),
    );
    return result;
  }

  /** Minimal staff list for chat — any active clinic member with USE_CHAT. */
  async findChatParticipants(
    clinicId: string,
    requestingUserId: string,
  ): Promise<any[]> {
    await this.verifyClinicAccess(requestingUserId, clinicId);
    const result = await this.staffRepository.findByClinic(clinicId, 1, 500);
    return result.data
      .filter((s) => s.status === staff_status.ACTIVE && s.user)
      .map((s) => ({
        id: s.id,
        userId: s.userId,
        role: s.role,
        firstName: s.user.firstName,
        lastName: s.user.lastName,
        email: s.user.email,
        phoneNumber: s.user.phoneNumber,
        profileImageUrl: (s.user as any).profileImageUrl ?? null,
      }));
  }

  async findOne(id: string): Promise<any> {
    const staff = await this.staffRepository.findOne({
      where: { id },
      relations: ['user', 'branch'],
    });
    if (!staff) throw new NotFoundException('Staff not found');
    return this.enrichStaffRecord(staff);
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
    const existing = await this.scheduleRepository.findByStaffAndDay(
      dto.staffId,
      dto.dayOfWeek,
    );
    const result = existing
      ? await this.scheduleRepository.update(existing.id, dto)
      : await this.scheduleRepository.create({
          ...dto,
          staff: staff,
        });

    if (staff?.userId) {
      try {
        const staffName =
          `${staff.user?.firstName || ''} ${staff.user?.lastName || ''}`.trim() ||
          'Membre du personnel';
        this.eventEmitter.emit('staff.schedule.changed', {
          staffId: staff.id,
          recipientIds: [staff.userId],
          channels: [NotificationChannel.IN_APP, NotificationChannel.EMAIL],
          context: {
            staffName,
          },
          data: {
            staffId: staff.id,
            clinicId: staff.clinicId,
            branchId: staff.branchId,
          },
        });
      } catch (err: any) {
        this.logger.warn(
          `Failed to notify staff of schedule creation: ${err.message}`,
        );
      }
    }

    return result;
  }

  /** Own schedule, or a member of the same facility. */
  async getStaffSchedule(staffId: string, requesterUserId?: string): Promise<any[]> {
    const staff = await this.findOne(staffId);
    if (requesterUserId && staff.userId !== requesterUserId) {
      await this.verifyClinicAccess(requesterUserId, staff.clinicId);
    }
    return this.scheduleRepository.findByStaffId(staffId);
  }

  async getClinicSchedules(clinicId: string, branchId?: string, requesterUserId?: string): Promise<any[]> {
    if (requesterUserId) await this.verifyClinicAccess(requesterUserId, clinicId);
    return this.scheduleRepository.findByClinicId(clinicId, branchId);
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
    const result = await this.scheduleRepository.update(scheduleId, dto);

    if (schedule?.staff?.userId) {
      try {
        const staffUser = schedule.staff.user;
        const staffName =
          `${staffUser?.firstName || ''} ${staffUser?.lastName || ''}`.trim() ||
          'Membre du personnel';
        this.eventEmitter.emit('staff.schedule.changed', {
          staffId: schedule.staffId,
          recipientIds: [schedule.staff.userId],
          channels: [NotificationChannel.IN_APP, NotificationChannel.EMAIL],
          context: {
            staffName,
          },
          data: {
            staffId: schedule.staffId,
            clinicId: schedule.staff.clinicId,
            branchId: schedule.staff.branchId,
          },
        });
      } catch (err: any) {
        this.logger.warn(
          `Failed to notify staff of schedule update: ${err.message}`,
        );
      }
    }

    return result;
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

    if (schedule?.staff?.userId) {
      try {
        const staffUser = schedule.staff.user;
        const staffName =
          `${staffUser?.firstName || ''} ${staffUser?.lastName || ''}`.trim() ||
          'Membre du personnel';
        this.eventEmitter.emit('staff.schedule.changed', {
          staffId: schedule.staffId,
          recipientIds: [schedule.staff.userId],
          channels: [NotificationChannel.IN_APP, NotificationChannel.EMAIL],
          context: {
            staffName,
          },
          data: {
            staffId: schedule.staffId,
            clinicId: schedule.staff.clinicId,
            branchId: schedule.staff.branchId,
          },
        });
      } catch (err: any) {
        this.logger.warn(
          `Failed to notify staff of schedule deletion: ${err.message}`,
        );
      }
    }
  }

  async findMyStaffRecord(userId: string, clinicId: string): Promise<any> {
    this.logger.debug(
      `Finding staff record for user ${userId} in clinic ${clinicId}`,
    );

    const staff = await this.staffRepository.findOne({
      where: { userId, clinicId },
      relations: ['user', 'customRole'],
    });

    if (staff) {
      this.logger.debug(`Found staff record: ${staff.id}`);
      return staff;
    }

    // If not found, check if this user is the clinic owner
    const isOwner =
      (await this.clinicOwnerRepository.findByUserAndClinic(userId, clinicId)) ??
      ((await this.ownsFacilityOrParent(userId, clinicId)) ? ({ user: null } as any) : null);

    if (isOwner) {
      this.logger.debug(
        `User ${userId} identified as clinic owner for ${clinicId}`,
      );
      return {
        id: 'owner',
        userId,
        clinicId,
        role: role_type.CLINIC_OWNER,
        isOwner: true,
        user: isOwner.user || { id: userId },
        customRole: {
          name: 'Clinic Owner',
          permissions: Object.values(staff_permission),
        },
      };
    }

    this.logger.warn(
      `No staff or owner record found for user ${userId} in clinic ${clinicId}`,
    );
    // Still nothing? Return null instead of throwing to avoid frontend crashes
    return null;
  }

  // ==================== Staff Leave Methods ====================

  async applyForLeave(
    dto: CreateStaffLeaveDto,
    requesterUserId?: string,
  ): Promise<any> {
    const staff = await this.findOne(dto.staffId);

    // Multi-tenant check: user can only apply for their own leave or must belong to the clinic
    if (requesterUserId && staff.userId !== requesterUserId) {
      await this.verifyClinicAccess(requesterUserId, staff.clinicId);
    }

    const leave = await this.leaveRepository.create({
      ...dto,
      attachmentUrl: dto.attachmentUrl ?? null,
      branchId: dto.branchId || staff.branchId, // Default to staff's primary branch if not specified
      staff: staff,
      status: leave_request_status.PENDING,
    });

    // Notify clinic owner
    try {
      const clinic = await this.clinicRepo.findOne({
        where: { id: staff.clinicId },
        relations: ['owner'],
      });
      const ownerUserId = clinic?.owner?.userId;
      if (ownerUserId) {
        this.eventEmitter.emit('staff.leave.requested', {
          eventName: 'staff.leave.requested',
          leaveId: leave.id,
          staffId: staff.id,
          clinicId: staff.clinicId,
          recipientIds: [ownerUserId],
          channels: [NotificationChannel.IN_APP],
          context: {
            staffName: staff.user
              ? `${staff.user.firstName} ${staff.user.lastName}`.trim()
              : 'Staff member',
            startDate: leave.startDate,
            endDate: leave.endDate,
            leaveType: leave.leaveType,
          },
          data: {
            leaveId: leave.id,
            staffId: staff.id,
            clinicId: staff.clinicId,
          },
        });
      }
    } catch (err) {
      this.logger.warn(
        `Failed to emit staff.leave.requested event: ${err.message}`,
      );
    }

    return leave;
  }

  async getStaffLeaves(
    staffId: string,
    requesterUserId?: string,
  ): Promise<any[]> {
    const staff = await this.findOne(staffId);
    if (requesterUserId && staff.userId !== requesterUserId) {
      await this.verifyClinicAccess(requesterUserId, staff.clinicId);
    }
    return this.leaveRepository.findByStaffId(staffId);
  }

  async getPendingLeaves(
    clinicId: string,
    requesterUserId?: string,
    branchId?: string,
  ): Promise<any[]> {
    if (requesterUserId) {
      await this.verifyClinicAccess(requesterUserId, clinicId);
    }
    return this.leaveRepository.findPendingByClinic(clinicId, branchId);
  }

  async getAllClinicLeaves(
    clinicId: string,
    status?: string,
    requesterUserId?: string,
    branchId?: string,
  ): Promise<any[]> {
    if (requesterUserId) {
      await this.verifyClinicAccess(requesterUserId, clinicId);
    }
    return this.leaveRepository.findAllByClinic(clinicId, status, branchId);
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

    // Notify staff member
    try {
      if (leave.staff?.userId) {
        this.eventEmitter.emit('staff.leave.approved', {
          eventName: 'staff.leave.approved',
          leaveId: leave.id,
          staffId: leave.staffId,
          clinicId: leave.staff.clinicId,
          recipientIds: [leave.staff.userId],
          channels: [NotificationChannel.IN_APP],
          context: {
            startDate: leave.startDate,
            endDate: leave.endDate,
            leaveType: leave.leaveType,
          },
          data: { leaveId: leave.id, staffId: leave.staffId },
        });
      }
    } catch (err) {
      this.logger.warn(
        `Failed to emit staff.leave.approved event: ${err.message}`,
      );
    }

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

    // Notify staff member
    try {
      if (leave.staff?.userId) {
        this.eventEmitter.emit('staff.leave.rejected', {
          eventName: 'staff.leave.rejected',
          leaveId: leave.id,
          staffId: leave.staffId,
          clinicId: leave.staff.clinicId,
          recipientIds: [leave.staff.userId],
          channels: [NotificationChannel.IN_APP],
          context: {
            reason: dto.rejectionReason || 'No reason provided',
            startDate: leave.startDate,
            endDate: leave.endDate,
          },
          data: { leaveId: leave.id, staffId: leave.staffId },
        });
      }
    } catch (err) {
      this.logger.warn(
        `Failed to emit staff.leave.rejected event: ${err.message}`,
      );
    }

    return result;
  }

  // ==================== Staff Leave Credits ====================

  /**
   * Get the current leave credit balance for a staff member.
   * Balance = sum of all credit transactions (positive = grants, negative = deductions).
   */
  async getLeaveBalance(
    staffId: string,
    requesterUserId?: string,
  ): Promise<{ balance: number; staffId: string }> {
    const staff = await this.findOne(staffId);
    if (requesterUserId && staff.userId !== requesterUserId) {
      await this.verifyClinicAccess(requesterUserId, staff.clinicId);
    }
    const balance = await this.leaveCreditRepository.getBalance(staffId);
    return { balance, staffId };
  }

  /**
   * Grant (or deduct) leave credits for a staff member.
   * @param staffId  - target staff record ID
   * @param amount   - positive to grant, negative to deduct
   * @param reason   - optional human-readable explanation
   * @param grantedById - user performing the action
   */
  async addLeaveCredits(
    staffId: string,
    amount: number,
    reason?: string,
    grantedById?: string | null,
    transactionType: StaffLeaveCreditType = StaffLeaveCreditType.GRANT,
  ): Promise<{ balance: number; staffId: string }> {
    const staff = await this.findOne(staffId);

    // Multi-tenant check: only authorized clinic managers can modify credits
    if (grantedById) {
      await this.verifyClinicAccess(grantedById, staff.clinicId);
    }

    if (!amount || amount === 0) {
      throw new BadRequestException('Credit amount must be non-zero');
    }

    const currentBalance = await this.leaveCreditRepository.getBalance(staffId);

    if (amount > 0 && currentBalance >= MAX_LEAVE_CREDIT_BALANCE) {
      throw new BadRequestException(
        `Le solde de congés est déjà au plafond maximal (${MAX_LEAVE_CREDIT_BALANCE} jours). Impossible d'ajouter des crédits.`,
      );
    }

    if (amount > 0 && currentBalance + amount > MAX_LEAVE_CREDIT_BALANCE) {
      throw new BadRequestException(
        `L'ajout de ${amount} jour(s) dépasserait le plafond maximal autorisé (${MAX_LEAVE_CREDIT_BALANCE} jours). Solde actuel : ${currentBalance} jours. Maximum possible à ajouter : ${MAX_LEAVE_CREDIT_BALANCE - currentBalance} jour(s).`,
      );
    }

    const txType =
      transactionType ||
      (amount > 0 ? StaffLeaveCreditType.GRANT : StaffLeaveCreditType.DEDUCT);

    await this.leaveCreditRepository.addTransaction({
      staffId,
      amount,
      transactionType: txType,
      reason: reason ?? null,
      grantedById: grantedById || null,
    });

    const balance = await this.leaveCreditRepository.getBalance(staffId);

    // Audit log
    if (grantedById) {
      await this.logAudit(
        staff.clinicId,
        staffId,
        grantedById,
        amount > 0 ? 'LEAVE_CREDIT_GRANTED' : 'LEAVE_CREDIT_DEDUCTED',
        null,
        { amount, balance, reason },
      );
    }

    return { balance, staffId };
  }

  /** Full transaction history for a staff member's leave credits */
  async getLeaveCreditsHistory(
    staffId: string,
    requesterUserId?: string,
  ): Promise<any[]> {
    const staff = await this.findOne(staffId);
    if (requesterUserId && staff.userId !== requesterUserId) {
      await this.verifyClinicAccess(requesterUserId, staff.clinicId);
    }
    return this.leaveCreditRepository.getHistory(staffId);
  }

  /**
   * 📅 ERP: Renew annual leave credits for active staff based on join/hire anniversary.
   *
   * Rules:
   * 1. Join date = staff.hiredAt || staff.createdAt.
   * 2. Onboarding (Year 0): Staff already received 30 days initial credit on creation.
   * 3. Anniversaries occur every full year (Year 1, 2, 3...) on the anniversary of joinDate.
   * 4. If staff has not completed 1 full year, renewal is skipped (not due).
   * 5. CAP RULE: If balance is already >= MAX_LEAVE_CREDIT_BALANCE (30), NO credits are added.
   *    A ledger entry with amount = 0 is recorded to mark this anniversary evaluated.
   * 6. If balance < 30, it is topped up to max 30 (never exceeds 30).
   * 7. Idempotent: Skips if this anniversary cycle is already recorded in the ledger.
   */
  async renewAllStaffAnnualCredits(
    asOfDate: Date | string = new Date(),
    clinicId?: string,
  ): Promise<{
    evaluatedCount: number;
    renewedCount: number;
    skippedAlreadyRenewed: number;
    skippedMaxed: number;
    notDueCount: number;
    asOfDate: string;
  }> {
    const targetDate =
      typeof asOfDate === 'string' ? new Date(asOfDate) : asOfDate;
    const whereClause: any = { status: staff_status.ACTIVE };
    if (clinicId) whereClause.clinicId = clinicId;

    const activeStaff = await this.staffRepository.find({
      where: whereClause,
      relations: ['user'],
    });

    let renewedCount = 0;
    let skippedAlreadyRenewed = 0;
    let skippedMaxed = 0;
    let notDueCount = 0;

    for (const staff of activeStaff) {
      const joinDate = staff.hiredAt
        ? new Date(staff.hiredAt)
        : new Date(staff.createdAt);

      const cycle = getAnniversaryRenewalCycle(joinDate, targetDate);

      if (!cycle || !cycle.isDue) {
        notDueCount++;
        continue;
      }

      const renewalReasonPrefix = `Renouvellement annuel (${cycle.cycleKey})`;

      // Check if this anniversary cycle was already processed
      const history = await this.leaveCreditRepository.getHistory(staff.id);
      const alreadyRenewed = history.some(
        (h) => h.reason && h.reason.includes(cycle.cycleKey),
      );

      if (alreadyRenewed) {
        skippedAlreadyRenewed++;
        continue;
      }

      const currentBalance = await this.leaveCreditRepository.getBalance(staff.id);

      // CAP ENFORCEMENT: If already maxed (>= 30), do NOT add credits!
      if (currentBalance >= MAX_LEAVE_CREDIT_BALANCE) {
        await this.leaveCreditRepository.addTransaction({
          staffId: staff.id,
          amount: 0,
          transactionType: StaffLeaveCreditType.GRANT,
          reason: `${renewalReasonPrefix} - Solde déjà au plafond maximal (${currentBalance}/${MAX_LEAVE_CREDIT_BALANCE} j)`,
          grantedById: null,
        });
        skippedMaxed++;
        continue;
      }

      // Top up to MAX_LEAVE_CREDIT_BALANCE (max 30 days)
      const change = Math.min(
        DEFAULT_ANNUAL_LEAVE_DAYS,
        MAX_LEAVE_CREDIT_BALANCE - currentBalance,
      );

      await this.leaveCreditRepository.addTransaction({
        staffId: staff.id,
        amount: change,
        transactionType: StaffLeaveCreditType.GRANT,
        reason: renewalReasonPrefix,
        grantedById: null,
      });

      renewedCount++;
    }

    this.logger.log(
      `[ERP] Anniversary staff leave renewal as of ${targetDate.toISOString().slice(0, 10)}: ` +
        `evaluated=${activeStaff.length}, renewed=${renewedCount}, maxed=${skippedMaxed}, alreadyRenewed=${skippedAlreadyRenewed}, notDue=${notDueCount}`,
    );

    return {
      evaluatedCount: activeStaff.length,
      renewedCount,
      skippedAlreadyRenewed,
      skippedMaxed,
      notDueCount,
      asOfDate: targetDate.toISOString().slice(0, 10),
    };
  }

  @OnEvent('cron.leave.annual-renewal')
  async handleAnnualLeaveRenewalCron(payload?: { asOfDate?: string }) {
    const targetDate = payload?.asOfDate ? new Date(payload.asOfDate) : new Date();
    this.logger.log(
      `[CRON] Triggered daily anniversary leave renewal check for staff`,
    );
    return this.renewAllStaffAnnualCredits(targetDate);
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
    // Staff members are patients too: staff profile + patient profile
    await ensurePatientProfile(this.clinicRepo.manager, savedUser);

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
    const permissions = await this.sanitizePermissions(
      clinicId,
      dto.permissions,
    );
    const role = await this.roleRepository.create({
      clinicId,
      name: dto.name,
      permissions,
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

  async getStaffRolesWithCounts(clinicId: string, branchId?: string) {
    // 1. Count active staff grouped by system role
    const systemRoleCounts = await this.staffRepository.getStaffRoleCounts(
      clinicId,
      branchId,
    );

    // 2. Get custom roles for this clinic
    const customRoles = await this.roleRepository.findAllByClinic(clinicId);

    // 3. Count active staff per custom role
    const customRoleCounts = await this.staffRepository.getCustomRoleCounts(
      clinicId,
      branchId,
    );

    // 4. Merge into unified response
    return [
      ...systemRoleCounts.map((r) => ({
        role: r.role,
        label: r.role.replace(/_/g, ' '),
        activeCount: parseInt(r.count, 10),
        isCustom: false,
      })),
      ...customRoles.map((cr) => ({
        role: cr.id,
        label: cr.name,
        activeCount: parseInt(
          customRoleCounts.find((c) => c.customRoleId === cr.id)?.count || '0',
          10,
        ),
        isCustom: true,
      })),
    ];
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

    if (dto.permissions !== undefined) {
      dto.permissions = await this.sanitizePermissions(
        role.clinicId,
        dto.permissions,
      );
    }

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
