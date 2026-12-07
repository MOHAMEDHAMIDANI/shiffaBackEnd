import { AppointmentService } from 'src/appointment/appointment.service';
import { AppointmentEntity } from 'src/appointment/entity/appointment.entity';
import { ClosureImpactService, ClosureScope } from 'src/facility_closure/closure-impact.service';
import {
  BadRequestException,
  ForbiddenException,
  forwardRef,
  Inject,
  Injectable,
  NotFoundException,
  ConflictException,
  Logger,
} from '@nestjs/common';
import { InjectEntityManager } from '@nestjs/typeorm';
import { EntityManager } from 'typeorm';
import { DoctorLeaveRepository } from './doctor_leave.repository';
import { CreateDoctorLeaveRequestDto } from './dto/create-doctor_leave.dto';
import { DoctorLeaveRequestEntity } from './entity/doctor_leave.entity';
import {
  leave_request_status,
  leave_type,
  role_type,
  appointment_status,
  NotificationChannel,
} from 'src/common/enum/all.enum';
import { EventEmitter2 } from '@nestjs/event-emitter';
import { LeaveBalanceService } from 'src/leave/leave-balance.service';
import { consumesBalance, leaveDays } from 'src/leave/leave-rules';
import { DoctorRepository } from 'src/doctor/doctor.repository';
import { ClinicOwnerRepository } from 'src/clinic_owner/clinic_owner.repository';
import { ClinicOwnerEntity } from 'src/clinic_owner/entity/clinic_owner.entity';
import { ReviewDoctorLeaveRequestDto } from './dto/review-doctor_leave.dto';
import { DoctorLeaveBranchRepository } from './doctor_leave_branch.repository';
import { AppointmentRepository } from 'src/appointment/repositories/appointment.repository';
import { DoctorBranchAssociationRepository } from 'src/doctor-branch-association/doctor_branch_association.repository';
import { LeaveCreditTransactionRepository } from './repositories/leave_credit_transaction.repository';
import { LeaveConflictRepository } from './repositories/leave_conflict.repository';
import {
  LeaveCreditTransactionType,
  LeaveCreditTransactionEntity,
} from './entity/leave_credit_transaction.entity';
import {
  LeaveAppointmentConflictEntity,
  ConflictResolutionStatus,
} from './entity/leave_appointment_conflict.entity';
import {
  ResolveConflictDto,
  BulkResolveConflictsDto,
  CancelAllConflictsDto,
} from './dto/resolve-conflict.dto';
import { DoctorBranchAssociationEntity } from 'src/doctor-branch-association/doctor_branch_associations.entity';
import { ClinicStaffRepository } from 'src/clinic_staff/clinic_staff.repository';
import { ClinicBranchRepository } from 'src/clinic_branch/clinic_branch.repository';

// ═══════════════════════════════════════════════════════════════════════════════
// INTERFACES
// ═══════════════════════════════════════════════════════════════════════════════

interface RequestUser {
  sub?: string;
  role?: role_type;
}

interface OwnerContext {
  owner: any;
  clinicIds: Set<string>;
  branchToClinic: Map<string, string>;
}

export interface DoctorInfoSummary {
  id: string;
  fullName: string | null;
  specialization: string | null;
}

export interface ClinicInfoSummary {
  id: string | null;
  name: string | null;
}

export interface BranchInfoSummary {
  id: string;
  clinicId: string | null;
  address: string | null;
  isMainBranch: boolean | null;
}

export interface PatientInfoSummary {
  id: string;
  fullName: string | null;
  email: string | null;
  phone: string | null;
}

export interface AppointmentConflictSummary {
  id: string;
  appointmentId: string;
  appointmentDate: string;
  appointmentTime: string | null;
  resolutionStatus: ConflictResolutionStatus;
  resolutionNote: string | null;
  resolvedAt: string | null;
  patient: PatientInfoSummary | null;
}

export interface ConflictSummaryStats {
  total: number;
  pending: number;
  resolved: number;
  byStatus: Record<ConflictResolutionStatus, number>;
}

export interface DoctorLeaveSummary {
  id: string;
  status: leave_request_status;
  leaveType: leave_type;
  doctor: DoctorInfoSummary;
  clinic: ClinicInfoSummary;
  branches: BranchInfoSummary[];
  startDate: string;
  endDate: string;
  createdAt: string | null;
  updatedAt: string | null;
  approvedAt: string | null;
  rejectionReason: string | null;
  reason?: string | null;
  attachmentUrl?: string | null;
  // 🆕 NEW: Conflict information
  conflicts?: AppointmentConflictSummary[];
  conflictSummary?: ConflictSummaryStats;
  canBeApproved?: boolean;
}

export interface PaginatedDoctorLeaveResponse {
  page: number;
  limit: number;
  total: number;
  totalPages: number;
  data: DoctorLeaveSummary[];
}

export interface LeaveWithConflictsResponse {
  leave: DoctorLeaveSummary;
  conflicts: AppointmentConflictSummary[];
  conflictSummary: ConflictSummaryStats;
  canBeApproved: boolean;
}

// ═══════════════════════════════════════════════════════════════════════════════
// SERVICE
// ═══════════════════════════════════════════════════════════════════════════════

@Injectable()
export class DoctorLeaveService {
  private readonly logger = new Logger(DoctorLeaveService.name);

  constructor(
    private readonly repository: DoctorLeaveRepository,
    private readonly leaveBranchRepository: DoctorLeaveBranchRepository,
    private readonly doctorRepository: DoctorRepository,
    private readonly clinicOwnerRepository: ClinicOwnerRepository,
    private readonly appointmentRepository: AppointmentRepository,
    private readonly doctorBranchAssociationRepository: DoctorBranchAssociationRepository,
    private readonly creditTransactionRepository: LeaveCreditTransactionRepository,
    private readonly conflictRepository: LeaveConflictRepository,
    private readonly eventEmitter: EventEmitter2,
    @InjectEntityManager()
    private readonly entityManager: EntityManager,
    private readonly clinicStaffRepository: ClinicStaffRepository,
    private readonly clinicBranchRepository: ClinicBranchRepository,
    @Inject(forwardRef(() => AppointmentService))
    private readonly appointmentService: AppointmentService,
    @Inject(forwardRef(() => ClosureImpactService))
    private readonly closureImpact: ClosureImpactService,
    private readonly leaveBalance: LeaveBalanceService,
  ) {}

  // ═══════════════════════════════════════════════════════════════════════════
  // CREATE LEAVE REQUEST
  // ═══════════════════════════════════════════════════════════════════════════

  async create(
    dto: CreateDoctorLeaveRequestDto,
    requester: RequestUser,
  ): Promise<LeaveWithConflictsResponse> {
    const { startDate, endDate } = this.parseDateRange(
      dto.startDate,
      dto.endDate,
    );
    const doctor = await this.doctorRepository.findOne(dto.doctorId);
    if (!doctor) {
      throw new NotFoundException('Doctor not found');
    }

    // Multi-tenant check: doctors can only request leave for themselves
    if (
      requester?.role === role_type.DOCTOR &&
      requester?.sub &&
      doctor.userId !== requester.sub
    ) {
      throw new ForbiddenException(
        'Doctors can only submit leave requests for themselves',
      );
    }

    // Get doctor's branch associations
    const branchAssociations =
      await this.doctorBranchAssociationRepository.findByDoctorId(dto.doctorId);
    const branchAssociationMap = new Map<
      string,
      DoctorBranchAssociationEntity
    >();
    branchAssociations.forEach((association) => {
      if (association.branchId) {
        branchAssociationMap.set(association.branchId, association);
      }
    });

    if (!branchAssociationMap.size) {
      throw new BadRequestException(
        'Doctor is not associated with any clinic branches',
      );
    }

    // Support single branchId or multiple clinicBranchIds
    const uniqueBranchIds = dto.branchId
      ? [dto.branchId]
      : [...new Set(dto.clinicBranchIds || [])];

    if (!uniqueBranchIds.length) {
      throw new BadRequestException(
        'At least one branch must be selected for leave',
      );
    }

    uniqueBranchIds.forEach((branchId) => {
      if (!branchAssociationMap.has(branchId)) {
        throw new ForbiddenException(
          'Doctor is not assigned to one of the selected branches',
        );
      }
    });

    // Determine clinic ID
    let clinicId = dto.clinicId ?? doctor.primaryBranch?.clinicId ?? null;
    let ownerContext: OwnerContext | null = null;

    // If requester is not the doctor themselves, verify manager/owner context
    if (requester?.role !== role_type.DOCTOR && requester?.sub) {
      ownerContext = await this.resolveOwnerContext(requester.sub);
      const ownership = await this.assertDoctorOwnership(
        dto.doctorId,
        ownerContext,
        branchAssociations,
      );

      if (clinicId && !ownerContext.clinicIds.has(clinicId)) {
        throw new ForbiddenException(
          'Clinic not managed by this user',
        );
      }

      clinicId = clinicId ?? ownership.defaultClinicId;

      uniqueBranchIds.forEach((branchId) => {
        if (!ownerContext?.branchToClinic.has(branchId)) {
          throw new ForbiddenException(
            'Clinic branch not managed by this user',
          );
        }
      });
    }

    // Resolve clinic from branches
    const branchClinicIds = uniqueBranchIds.map((branchId) => {
      const association = branchAssociationMap.get(branchId);
      if (association?.branch?.clinicId) {
        return association.branch.clinicId;
      }
      if (ownerContext?.branchToClinic.has(branchId)) {
        return ownerContext.branchToClinic.get(branchId) ?? null;
      }
      return null;
    });

    if (branchClinicIds.some((id) => !id)) {
      throw new BadRequestException('Unable to resolve clinic for branch');
    }

    const branchClinicIdSet = new Set(branchClinicIds as string[]);
    if (branchClinicIdSet.size > 1) {
      throw new BadRequestException(
        'Leave requests must target branches from the same clinic',
      );
    }

    const branchClinicId = branchClinicIdSet.values().next().value as string;
    if (clinicId && clinicId !== branchClinicId) {
      throw new BadRequestException(
        'Clinic does not match the selected branches',
      );
    }

    clinicId = clinicId ?? branchClinicId;
    if (!clinicId) {
      throw new BadRequestException('Clinic context is required for leave');
    }

    if (ownerContext && !ownerContext.clinicIds.has(clinicId)) {
      throw new ForbiddenException('Clinic not owned by this clinic owner');
    }

    // Validate credits and leave conflicts
    await this.ensureSufficientCredits(
      doctor.id,
      uniqueBranchIds,
      startDate,
      endDate,
      dto.leaveType ?? leave_type.SICK,
    );
    await this.ensureNoLeaveConflicts(
      dto.doctorId,
      startDate,
      endDate,
      undefined,
      undefined,
      dto.isGlobal ? null : dto.staffAssignmentId,
    );

    // Create the leave request
    const created = await this.repository.create({
      doctorId: dto.doctorId,
      clinicId,
      branchId: dto.branchId ?? uniqueBranchIds[0], // Direct branch association
      startDate,
      endDate,
      reason: dto.reason ?? null,
      leaveType: dto.leaveType ?? leave_type.SICK,
      status: leave_request_status.PENDING,
      approvedById: null,
      approvedAt: null,
      rejectionReason: null,
      attachmentUrl: dto.attachmentUrl ?? null,
      staffAssignmentId: dto.isGlobal ? null : (dto.staffAssignmentId ?? null),
    });

    await this.leaveBranchRepository.replaceLeaveBranches(
      created.id,
      uniqueBranchIds,
    );

    // 🆕 Detect and store appointment conflicts (GitHub-style)
    await this.detectAndStoreConflicts(
      created.id,
      dto.doctorId,
      startDate,
      endDate,
    );

    // Return with conflicts information
    const result = await this.getLeaveWithConflicts(created.id);

    // Notify clinic owner about the leave request
    try {
      const clinic = await this.entityManager
        .getRepository('ClinicEntity')
        .findOne({
          where: { id: clinicId },
          relations: ['owner'],
        });

      const ownerUserId = (clinic as any)?.owner?.userId;

      if (ownerUserId) {
        this.eventEmitter.emit('doctor.leave.requested', {
          eventName: 'doctor.leave.requested',
          leaveId: created.id,
          doctorId: created.doctorId,
          clinicId: created.clinicId,
          recipientIds: [ownerUserId],
          channels: [NotificationChannel.IN_APP],
          context: {
            doctorName: doctor.user
              ? `${doctor.user.firstName} ${doctor.user.lastName}`
              : 'Doctor',
            startDate: created.startDate,
            endDate: created.endDate,
            leaveType: created.leaveType,
          },
          data: { leaveId: created.id },
        });
      }
    } catch (err) {
      this.logger.warn(
        `Failed to send leave request notification: ${err.message}`,
      );
    }

    return result;
  }

  // ═══════════════════════════════════════════════════════════════════════════
  // GET LEAVE WITH CONFLICTS
  // ═══════════════════════════════════════════════════════════════════════════

  async getLeaveWithConflicts(
    leaveId: string,
  ): Promise<LeaveWithConflictsResponse> {
    const leave = await this.repository.findOneWithRelations(leaveId);
    const conflicts =
      await this.conflictRepository.getConflictsForLeave(leaveId);
    const conflictSummary =
      await this.conflictRepository.getConflictSummary(leaveId);

    const canBeApproved =
      leave.status === leave_request_status.PENDING &&
      conflictSummary.pending === 0;

    return {
      leave: this.mapLeaveToSummary(leave),
      conflicts: conflicts.map((c) => this.mapConflictToSummary(c)),
      conflictSummary,
      canBeApproved,
    };
  }

  // ═══════════════════════════════════════════════════════════════════════════
  // FIND OPERATIONS
  // ═══════════════════════════════════════════════════════════════════════════

  async findForDoctor(
    userId: string,
    options: {
      status?: leave_request_status;
      page?: number;
      limit?: number;
    } = {},
  ): Promise<PaginatedDoctorLeaveResponse> {
    const { status, page: rawPage = 1, limit: rawLimit = 20 } = options;
    const safePage =
      Number.isFinite(rawPage) && rawPage > 0 ? Math.floor(rawPage) : 1;
    const safeLimit =
      Number.isFinite(rawLimit) && rawLimit > 0 && rawLimit <= 100
        ? Math.floor(rawLimit)
        : 20;

    const doctor = await this.doctorRepository.findOneByUserId(userId);
    if (!doctor) {
      throw new NotFoundException('Doctor not found for this user');
    }

    const skip = (safePage - 1) * safeLimit;
    const { data, total } = await this.repository.findByDoctorIdsPaginated(
      [doctor.id],
      status,
      skip,
      safeLimit,
    );

    // Include conflict summary for each leave
    const dataWithConflicts = await Promise.all(
      data.map(async (leave) => {
        const conflictSummary =
          await this.conflictRepository.getConflictSummary(leave.id);
        const summary = this.mapLeaveToSummary(leave);
        return {
          ...summary,
          conflictSummary,
          canBeApproved:
            leave.status === leave_request_status.PENDING &&
            conflictSummary.pending === 0,
        };
      }),
    );

    return {
      page: safePage,
      limit: safeLimit,
      total,
      totalPages: total === 0 ? 0 : Math.ceil(total / safeLimit),
      data: dataWithConflicts,
    };
  }

  async findForOwner(
    ownerId: string,
    options: {
      status?: leave_request_status;
      page?: number;
      limit?: number;
      branchId?: string;
      clinicId?: string;
    } = {},
  ): Promise<PaginatedDoctorLeaveResponse> {
    const {
      status,
      page: rawPage = 1,
      limit: rawLimit = 20,
      branchId,
      clinicId,
    } = options;
    const safePage =
      Number.isFinite(rawPage) && rawPage > 0 ? Math.floor(rawPage) : 1;
    const safeLimit =
      Number.isFinite(rawLimit) && rawLimit > 0 && rawLimit <= 100
        ? Math.floor(rawLimit)
        : 20;

    const ownerContext = await this.resolveOwnerContext(ownerId);
    let clinicIds = [...ownerContext.clinicIds];
    if (clinicId && clinicIds.includes(clinicId)) {
      clinicIds = [clinicId];
    }
    const doctorIds = await this.doctorRepository.findIdsByClinicIds(clinicIds);

    if (!clinicIds.length && !doctorIds.length) {
      return {
        page: safePage,
        limit: safeLimit,
        total: 0,
        totalPages: 0,
        data: [],
      };
    }

    const skip = (safePage - 1) * safeLimit;
    const { data, total } =
      await this.repository.findByOwnerClinicsOrDoctorsPaginated(
        clinicIds,
        doctorIds,
        status,
        skip,
        safeLimit,
        branchId,
      );

    // Include conflict summary for each leave
    const dataWithConflicts = await Promise.all(
      data.map(async (leave) => {
        const conflictSummary =
          await this.conflictRepository.getConflictSummary(leave.id);
        const summary = this.mapLeaveToSummary(leave);
        return {
          ...summary,
          conflictSummary,
          canBeApproved:
            leave.status === leave_request_status.PENDING &&
            conflictSummary.pending === 0,
        };
      }),
    );

    return {
      page: safePage,
      limit: safeLimit,
      total,
      totalPages: total === 0 ? 0 : Math.ceil(total / safeLimit),
      data: dataWithConflicts,
    };
  }

  // ═══════════════════════════════════════════════════════════════════════════
  // IMPACT (what approving the leave cancels)
  // ═══════════════════════════════════════════════════════════════════════════

  /** Appointments and tickets the leave would cancel — shown before approving. */
  async previewImpact(leaveId: string, ownerId: string) {
    const ownerContext = await this.resolveOwnerContext(ownerId);
    const leave = await this.repository.findOne(leaveId);
    await this.assertDoctorOwnership(leave.doctorId, ownerContext);
    return this.closureImpact.preview(this.leaveScope(leave));
  }

  private leaveScope(leave: DoctorLeaveRequestEntity): ClosureScope {
    const iso = (d: Date | string) => (typeof d === 'string' ? d.slice(0, 10) : new Date(d).toISOString().slice(0, 10));
    const branchIds = (leave.branches ?? []).map((b) => b.clinicBranchId);
    return {
      kind: 'DOCTOR',
      doctorId: leave.doctorId,
      branchIds: branchIds.length ? branchIds : leave.branchId ? [leave.branchId] : null,
      from: iso(leave.startDate),
      to: iso(leave.endDate),
    };
  }

  private leaveReason(leave: DoctorLeaveRequestEntity): string {
    const until = typeof leave.endDate === 'string' ? leave.endDate : new Date(leave.endDate).toISOString().slice(0, 10);
    return `Le médecin est en congé jusqu'au ${until}`;
  }

  private async pendingConflictIds(leaveId: string): Promise<string[]> {
    const rows = await this.entityManager.query(
      `SELECT id FROM leave_appointment_conflicts WHERE leave_request_id = $1 AND "resolutionStatus" = 'PENDING'`,
      [leaveId],
    );
    return rows.map((r: any) => r.id);
  }

  /** Cancels an appointment for the leave: frees the slot and notifies the patient. */
  private async cancelForLeave(appointmentId: string) {
    const appointment = await this.entityManager.findOne(AppointmentEntity, { where: { id: appointmentId } });
    if (!appointment || appointment.status === appointment_status.CANCELLED) return;
    await this.appointmentService.cancelAndNotify(appointment, 'Le médecin est en congé', 'SYSTEM');
  }

  // ═══════════════════════════════════════════════════════════════════════════
  // APPROVE / REJECT
  // ═══════════════════════════════════════════════════════════════════════════

  async approve(
    leaveId: string,
    ownerId: string,
  ): Promise<LeaveWithConflictsResponse> {
    const ownerContext = await this.resolveOwnerContext(ownerId);
    const leave = await this.repository.findOne(leaveId);

    // 🛡️ GUARD: Only pending leaves can be approved
    if (leave.status !== leave_request_status.PENDING) {
      throw new BadRequestException(
        `Cannot approve a leave request with status '${leave.status}'. Only PENDING requests can be approved.`,
      );
    }

    await this.assertDoctorOwnership(leave.doctorId, ownerContext);

    // Validate credits and leave conflicts (re-check at approval time)
    const branchIds = leave.branches.map((b) => b.clinicBranchId);
    await this.ensureSufficientCredits(
      leave.doctorId,
      branchIds,
      leave.startDate,
      leave.endDate,
      leave.leaveType,
    );
    await this.ensureNoLeaveConflicts(
      leave.doctorId,
      leave.startDate,
      leave.endDate,
      leave.id,
      [leave_request_status.APPROVED],
      leave.staffAssignmentId,
    );

    // 💰 DEDUCT CREDITS in a transaction
    await this.deductCreditsForLeave(leave, ownerContext.owner.userId);

    // Update leave status
    await this.repository.update(leaveId, {
      status: leave_request_status.APPROVED,
      approvedById: ownerContext.owner.userId,
      approvedAt: new Date(),
      rejectionReason: null,
    });

    // Patients who booked (appointments, tickets) in the leave are cancelled
    // and notified now — re-detected at approval, scoped to the leave's branches.
    try {
      const applied = await this.closureImpact.apply(this.leaveScope(leave), this.leaveReason(leave));
      const pendingIds = await this.pendingConflictIds(leaveId);
      if (pendingIds.length) await this.conflictRepository.bulkResolve(pendingIds, {
          resolutionStatus: ConflictResolutionStatus.CANCELLED,
          resolutionNote: "Annulé automatiquement à l'approbation du congé",
          resolvedBy: ownerContext.owner.userId,
        } as any);
      this.logger.log(
        `Leave ${leaveId} approved: ${applied.appointments} appointment(s) and ${applied.tickets} ticket(s) cancelled`,
      );
    } catch (err) {
      this.logger.error(`Leave ${leaveId}: could not cancel covered appointments: ${err.message}`);
    }

    const result = await this.getLeaveWithConflicts(leaveId);

    // Notify doctor about leave approval
    try {
      const doctor = await this.doctorRepository.findOne(leave.doctorId);
      if (doctor?.userId) {
        this.eventEmitter.emit('doctor.leave.approved', {
          eventName: 'doctor.leave.approved',
          leaveId: leave.id,
          doctorId: leave.doctorId,
          clinicId: leave.clinicId,
          recipientIds: [doctor.userId],
          channels: [NotificationChannel.IN_APP],
          context: {
            startDate: leave.startDate,
            endDate: leave.endDate,
            leaveType: leave.leaveType,
            status: 'APPROVED',
          },
          data: { leaveId: leave.id },
        });
      }
    } catch (err) {
      this.logger.warn(
        `Failed to send leave approval notification: ${err.message}`,
      );
    }

    return result;
  }

  async reject(
    leaveId: string,
    ownerId: string,
    dto: ReviewDoctorLeaveRequestDto,
  ): Promise<LeaveWithConflictsResponse> {
    const ownerContext = await this.resolveOwnerContext(ownerId);
    const leave = await this.repository.findOne(leaveId);

    // 🛡️ GUARD: Only pending leaves can be rejected
    if (leave.status !== leave_request_status.PENDING) {
      throw new BadRequestException(
        `Cannot reject a leave request with status '${leave.status}'. Only PENDING requests can be rejected.`,
      );
    }

    await this.assertDoctorOwnership(leave.doctorId, ownerContext);

    // Update leave status
    await this.repository.update(leaveId, {
      status: leave_request_status.REJECTED,
      approvedById: ownerContext.owner.userId,
      approvedAt: new Date(),
      rejectionReason: dto.rejectionReason ?? null,
    });

    // Clean up conflicts (no longer relevant)
    await this.conflictRepository.deleteConflictsForLeave(leaveId);

    const result = await this.getLeaveWithConflicts(leaveId);

    // Notify doctor about leave rejection
    try {
      const doctor = await this.doctorRepository.findOne(leave.doctorId);
      if (doctor?.userId) {
        this.eventEmitter.emit('doctor.leave.rejected', {
          eventName: 'doctor.leave.rejected',
          leaveId: leave.id,
          doctorId: leave.doctorId,
          clinicId: leave.clinicId,
          recipientIds: [doctor.userId],
          channels: [NotificationChannel.IN_APP],
          context: {
            startDate: leave.startDate,
            endDate: leave.endDate,
            leaveType: leave.leaveType,
            status: 'REJECTED',
            reason: dto.rejectionReason || 'No reason provided',
            rejectionReason: dto.rejectionReason || 'No reason provided',
          },
          data: { leaveId: leave.id },
        });
      }
    } catch (err) {
      this.logger.warn(
        `Failed to send leave rejection notification: ${err.message}`,
      );
    }

    return result;
  }

  // ═══════════════════════════════════════════════════════════════════════════
  // CANCEL LEAVE (by doctor or owner)
  // ═══════════════════════════════════════════════════════════════════════════

  async cancel(
    leaveId: string,
    userId: string,
  ): Promise<LeaveWithConflictsResponse> {
    const leave = await this.repository.findOneWithRelations(leaveId);
    if (!leave) {
      throw new NotFoundException('Leave request not found');
    }

    // Multi-tenant check: user must be either the doctor or an authorized clinic manager
    const doctor = await this.doctorRepository.findOne(leave.doctorId);
    const isSelfDoctor = doctor?.userId === userId;
    if (!isSelfDoctor) {
      const ownerContext = await this.resolveOwnerContext(userId);
      if (!ownerContext.clinicIds.has(leave.clinicId)) {
        throw new ForbiddenException(
          'You do not have permission to cancel this leave request',
        );
      }
    }

    // Only PENDING or APPROVED leaves can be cancelled
    if (
      ![leave_request_status.PENDING, leave_request_status.APPROVED].includes(
        leave.status,
      )
    ) {
      throw new BadRequestException(
        `Cannot cancel a leave request with status '${leave.status}'.`,
      );
    }

    // If approved, reverse the credit deduction
    if (leave.status === leave_request_status.APPROVED) {
      await this.reverseCreditsForLeave(leave, userId);
    }

    await this.repository.update(leaveId, {
      status: leave_request_status.CANCELLED,
    });

    // Clean up conflicts
    await this.conflictRepository.deleteConflictsForLeave(leaveId);

    return this.getLeaveWithConflicts(leaveId);
  }

  // ═══════════════════════════════════════════════════════════════════════════
  // CONFLICT MANAGEMENT (GitHub-style)
  // ═══════════════════════════════════════════════════════════════════════════

  /**
   * Get all conflicts for a leave request
   */
  async getConflicts(leaveId: string): Promise<{
    conflicts: AppointmentConflictSummary[];
    summary: ConflictSummaryStats;
    canBeApproved: boolean;
  }> {
    const leave = await this.repository.findOne(leaveId);
    const conflicts =
      await this.conflictRepository.getConflictsForLeave(leaveId);
    const summary = await this.conflictRepository.getConflictSummary(leaveId);

    return {
      conflicts: conflicts.map((c) => this.mapConflictToSummary(c)),
      summary,
      canBeApproved:
        leave.status === leave_request_status.PENDING && summary.pending === 0,
    };
  }

  /**
   * Resolve a single conflict
   */
  async resolveConflict(
    leaveId: string,
    conflictId: string,
    dto: ResolveConflictDto,
    userId: string,
  ): Promise<AppointmentConflictSummary> {
    const leave = await this.repository.findOne(leaveId);
    if (!leave) {
      throw new NotFoundException('Leave request not found');
    }
    const ownerContext = await this.resolveOwnerContext(userId);
    if (!ownerContext.clinicIds.has(leave.clinicId)) {
      throw new ForbiddenException(
        'You do not have permission to manage conflicts for this clinic',
      );
    }

    const conflict = await this.conflictRepository.findOne(conflictId);
    if (!conflict || conflict.leaveRequestId !== leaveId) {
      throw new NotFoundException('Conflict not found for this leave request');
    }

    if (conflict.resolutionStatus !== ConflictResolutionStatus.PENDING) {
      throw new BadRequestException('This conflict has already been resolved');
    }

    // Validate resolution data
    if (
      dto.resolutionStatus === ConflictResolutionStatus.RESCHEDULED &&
      !dto.rescheduledToAppointmentId
    ) {
      throw new BadRequestException(
        'rescheduledToAppointmentId is required when rescheduling',
      );
    }
    if (
      dto.resolutionStatus === ConflictResolutionStatus.REASSIGNED &&
      !dto.reassignedToDoctorId
    ) {
      throw new BadRequestException(
        'reassignedToDoctorId is required when reassigning',
      );
    }

    // If cancelling, actually cancel the appointment
    if (dto.resolutionStatus === ConflictResolutionStatus.CANCELLED) {
      await this.cancelForLeave(conflict.appointmentId);
    }

    const resolved = await this.conflictRepository.resolveConflict(conflictId, {
      resolutionStatus: dto.resolutionStatus,
      resolutionNote: dto.resolutionNote,
      rescheduledToAppointmentId: dto.rescheduledToAppointmentId,
      reassignedToDoctorId: dto.reassignedToDoctorId,
      resolvedBy: userId,
    });

    return this.mapConflictToSummary(resolved);
  }

  /**
   * Bulk resolve conflicts
   */
  async bulkResolveConflicts(
    leaveId: string,
    dto: BulkResolveConflictsDto,
    userId: string,
  ): Promise<{ resolved: number; summary: ConflictSummaryStats }> {
    // Verify all conflicts belong to this leave
    const existingConflicts =
      await this.conflictRepository.getConflictsForLeave(leaveId);
    const existingIds = new Set(existingConflicts.map((c) => c.id));

    const invalidIds = dto.conflictIds.filter((id) => !existingIds.has(id));
    if (invalidIds.length > 0) {
      throw new BadRequestException(
        `Invalid conflict IDs: ${invalidIds.join(', ')}`,
      );
    }

    // If cancelling, actually cancel the appointments
    if (dto.resolutionStatus === ConflictResolutionStatus.CANCELLED) {
      const conflictsToCancel = existingConflicts.filter(
        (c) =>
          dto.conflictIds.includes(c.id) &&
          c.resolutionStatus === ConflictResolutionStatus.PENDING,
      );
      for (const conflict of conflictsToCancel) {
        await this.cancelForLeave(conflict.appointmentId);
      }
    }

    await this.conflictRepository.bulkResolve(dto.conflictIds, {
      resolutionStatus: dto.resolutionStatus,
      resolutionNote: dto.resolutionNote,
      resolvedBy: userId,
    });

    const summary = await this.conflictRepository.getConflictSummary(leaveId);
    return { resolved: dto.conflictIds.length, summary };
  }

  /**
   * Cancel all conflicting appointments at once
   */
  async cancelAllConflicts(
    leaveId: string,
    dto: CancelAllConflictsDto,
    userId: string,
  ): Promise<{ cancelled: number; summary: ConflictSummaryStats }> {
    const leave = await this.repository.findOne(leaveId);
    if (!leave) {
      throw new NotFoundException('Leave request not found');
    }
    const ownerContext = await this.resolveOwnerContext(userId);
    if (!ownerContext.clinicIds.has(leave.clinicId)) {
      throw new ForbiddenException(
        'You do not have permission to cancel conflicts for this clinic',
      );
    }

    const pendingConflicts =
      await this.conflictRepository.getPendingConflicts(leaveId);

    if (pendingConflicts.length === 0) {
      const summary = await this.conflictRepository.getConflictSummary(leaveId);
      return { cancelled: 0, summary };
    }

    // Cancel all appointments
    for (const conflict of pendingConflicts) {
      await this.cancelForLeave(conflict.appointmentId);
    }

    // Resolve all conflicts
    await this.conflictRepository.bulkResolve(
      pendingConflicts.map((c) => c.id),
      {
        resolutionStatus: ConflictResolutionStatus.CANCELLED,
        resolutionNote:
          dto.cancellationReason ?? 'Bulk cancelled for doctor leave',
        resolvedBy: userId,
      },
    );

    // TODO: If dto.notifyPatients, send notifications

    const summary = await this.conflictRepository.getConflictSummary(leaveId);
    return { cancelled: pendingConflicts.length, summary };
  }

  /**
   * Refresh conflicts (re-detect after appointments changed externally)
   */
  async refreshConflicts(leaveId: string): Promise<LeaveWithConflictsResponse> {
    const leave = await this.repository.findOneWithRelations(leaveId);

    if (leave.status !== leave_request_status.PENDING) {
      throw new BadRequestException(
        'Can only refresh conflicts for pending leave requests',
      );
    }

    // Re-detect conflicts
    await this.detectAndStoreConflicts(
      leave.id,
      leave.doctorId,
      this.normalizeDate(leave.startDate),
      this.normalizeDate(leave.endDate),
    );

    return this.getLeaveWithConflicts(leaveId);
  }

  // ═══════════════════════════════════════════════════════════════════════════
  // CREDIT MANAGEMENT
  // ═══════════════════════════════════════════════════════════════════════════

  /**
   * Get credit balance for a doctor at a specific branch
   */
  async getCreditBalance(
    doctorId: string,
    branchId: string,
    callerUserId?: string,
  ): Promise<{
    balance: number;
    branchAssociationId: string;
  }> {
    if (callerUserId) {
      const doctor = await this.doctorRepository.findOne(doctorId);
      const isSelfDoctor = doctor?.userId === callerUserId;
      if (!isSelfDoctor) {
        const ownerContext = await this.resolveOwnerContext(callerUserId);
        if (!ownerContext.branchToClinic.has(branchId)) {
          throw new ForbiddenException('Branch not managed by this user');
        }
      }
    }

    const association =
      await this.doctorBranchAssociationRepository.findByDoctorAndBranch(
        doctorId,
        branchId,
      );
    if (!association) {
      throw new NotFoundException('Doctor is not associated with this branch');
    }

    const balance = await this.leaveBalance.balance({ kind: 'doctor', associationId: association.id });
    return { balance, branchAssociationId: association.id };
  }

  /**
   * Get credit transaction history
   */
  async getCreditHistory(
    doctorId: string,
    branchId: string,
    options: { page?: number; limit?: number } = {},
    callerUserId?: string,
  ) {
    if (callerUserId) {
      const doctor = await this.doctorRepository.findOne(doctorId);
      const isSelfDoctor = doctor?.userId === callerUserId;
      if (!isSelfDoctor) {
        const ownerContext = await this.resolveOwnerContext(callerUserId);
        if (!ownerContext.branchToClinic.has(branchId)) {
          throw new ForbiddenException('Branch not managed by this user');
        }
      }
    }

    const association =
      await this.doctorBranchAssociationRepository.findByDoctorAndBranch(
        doctorId,
        branchId,
      );
    if (!association) {
      throw new NotFoundException('Doctor is not associated with this branch');
    }

    const { page = 1, limit = 50 } = options;
    const skip = (page - 1) * limit;

    return this.creditTransactionRepository.getTransactionHistory(
      association.id,
      { skip, take: limit },
    );
  }

  /**
   * Add credits (accrual, adjustment)
   */
  async addCredits(
    doctorId: string,
    branchId: string,
    amount: number,
    reason: string,
    createdBy: string,
    type: LeaveCreditTransactionType = LeaveCreditTransactionType.ADJUSTMENT,
  ): Promise<{ newBalance: number }> {
    if (createdBy) {
      const ownerContext = await this.resolveOwnerContext(createdBy);
      if (!ownerContext.branchToClinic.has(branchId)) {
        throw new ForbiddenException('Branch not managed by this user');
      }
    }

    const association =
      await this.doctorBranchAssociationRepository.findByDoctorAndBranch(
        doctorId,
        branchId,
      );
    if (!association) {
      throw new NotFoundException('Doctor is not associated with this branch');
    }

    // signed: the owner adds or removes days (with a reason); only additions are capped
    const value = Number(amount);
    if (!Number.isFinite(value) || value === 0) {
      throw new BadRequestException({ code: 'LEAVE_CREDIT_AMOUNT', message: 'Credit amount must be a non-zero number' });
    }
    const account = { kind: 'doctor' as const, associationId: association.id };
    const policy = await this.leaveBalance.policyFor(association.branch?.clinicId ?? (await this.leaveBalance.accountInfo(account))!.clinicId);
    const currentBalance = await this.leaveBalance.balance(account);
    if (value > 0 && currentBalance + value > policy.maxBalance) {
      throw new BadRequestException({
        code: 'LEAVE_CREDIT_CAP',
        message: `Adding ${value} day(s) would exceed the facility's maximum balance (${policy.maxBalance} days). Current balance: ${currentBalance}.`,
        max: policy.maxBalance,
        balance: currentBalance,
      });
    }
    const res = await this.leaveBalance.post(account, {
      amount: value,
      kind: type === LeaveCreditTransactionType.ACCRUAL ? 'accrual' : 'adjust',
      reason: reason || (value > 0 ? 'Ajout manuel' : 'Retrait manuel'),
      by: createdBy,
      doctorId,
    });
    return { newBalance: res!.balance };
  }

  // ═══════════════════════════════════════════════════════════════════════════
  // PRIVATE HELPERS
  // ═══════════════════════════════════════════════════════════════════════════

  private normalizeDate(value: Date | string): Date {
    if (value instanceof Date) return value;
    return new Date(value);
  }

  private parseDateRange(start: string, end: string) {
    const startDate = new Date(start);
    const endDate = new Date(end);

    if (Number.isNaN(startDate.valueOf()) || Number.isNaN(endDate.valueOf())) {
      throw new BadRequestException('Invalid date range');
    }

    if (endDate < startDate) {
      throw new BadRequestException({ code: 'LEAVE_BAD_RANGE', message: 'End date must be after start date' });
    }

    startDate.setHours(0, 0, 0, 0);
    endDate.setHours(23, 59, 59, 999);

    return { startDate, endDate };
  }

  private async resolveOwnerContext(adminId?: string): Promise<{
    owner: any;
    clinicIds: Set<string>;
    branchToClinic: Map<string, string>;
  }> {
    if (!adminId) {
      throw new ForbiddenException('Clinic admin context is required');
    }

    const owner = await this.clinicOwnerRepository.findOneById(adminId);
    if (owner?.clinics?.length) {
      const clinicIds = new Set<string>();
      const branchToClinic = new Map<string, string>();
      owner.clinics.forEach((clinic) => {
        clinicIds.add(clinic.id);
        clinic.branches?.forEach((branch) => {
          branchToClinic.set(branch.id, clinic.id);
        });
      });
      return { owner, clinicIds, branchToClinic };
    }

    // Try resolving as clinic staff
    const staffRecords = await this.clinicStaffRepository.findByUser(adminId);

    if (staffRecords && staffRecords.length > 0) {
      const clinicIds = new Set<string>();
      const branchToClinic = new Map<string, string>();

      for (const record of staffRecords) {
        if ((record.status as string) !== 'ACTIVE') continue;
        clinicIds.add(record.clinicId);

        // Add branches from the direct clinicId
        const directBranches =
          await this.clinicBranchRepository.findAllByClinicId(record.clinicId);
        for (const branch of directBranches) {
          branchToClinic.set(branch.id, record.clinicId);
        }

        // Also add branches from staff_branch_associations (multi-branch staff)
        if (record.branchAssociations?.length) {
          for (const assoc of record.branchAssociations) {
            if (assoc.branch?.id && assoc.branch?.clinicId) {
              clinicIds.add(assoc.branch.clinicId);
              branchToClinic.set(assoc.branch.id, assoc.branch.clinicId);
            }
          }
        }
      }

      if (clinicIds.size > 0) {
        return { owner: { userId: adminId }, clinicIds, branchToClinic };
      }
    }

    throw new NotFoundException('Clinic owner or staff not found');
  }

  private async assertDoctorOwnership(
    doctorId: string,
    ownerContext: OwnerContext,
    preloadedAssociations?: DoctorBranchAssociationEntity[],
  ): Promise<{
    defaultClinicId: string | null;
    associations: DoctorBranchAssociationEntity[];
  }> {
    const doctor = await this.doctorRepository.findWithBranches(doctorId);
    const associations =
      preloadedAssociations ??
      (await this.doctorBranchAssociationRepository.findByDoctorId(doctorId));

    const clinicIds = new Set<string>();
    if (doctor?.primaryBranch?.clinicId) {
      clinicIds.add(doctor.primaryBranch.clinicId);
    }
    associations.forEach((association) => {
      if (association.branch?.clinicId) {
        clinicIds.add(association.branch.clinicId);
      }
    });

    const isLinkedToOwner = [...clinicIds].some((clinicId) =>
      ownerContext.clinicIds.has(clinicId),
    );
    if (!isLinkedToOwner) {
      throw new ForbiddenException('Doctor not associated with your clinics');
    }

    const defaultClinicId =
      doctor?.primaryBranch?.clinicId ??
      associations[0]?.branch?.clinicId ??
      null;
    return { defaultClinicId, associations };
  }

  /**
   * A leave of a type that uses the balance (facility policy) must be covered in
   * every branch it covers (balance from the ledger, plus the days of advance).
   */
  private async ensureSufficientCredits(
    doctorId: string,
    branchIds: string[],
    startDate: Date | string,
    endDate: Date | string,
    leaveType: string,
  ): Promise<void> {
    const startDateObj = this.normalizeDate(startDate);
    const endDateObj = this.normalizeDate(endDate);
    if (Number.isNaN(startDateObj.valueOf()) || Number.isNaN(endDateObj.valueOf())) {
      throw new BadRequestException('Invalid date range for credit check');
    }
    const requestedDays = leaveDays(startDateObj, endDateObj);
    const associations = await this.doctorBranchAssociationRepository.findByDoctorId(doctorId);
    const relevant = associations.filter((assoc) => branchIds.includes(assoc.branchId));
    if (!relevant.length) {
      throw new BadRequestException('Doctor is not associated with the requested branches');
    }
    for (const assoc of relevant) {
      const policy = await this.leaveBalance.policyFor(assoc.branch.clinicId);
      const balance = await this.leaveBalance.balance({ kind: 'doctor', associationId: assoc.id });
      this.leaveBalance.assertCanTake(policy, leaveType, balance, requestedDays);
    }
  }

  private async ensureNoLeaveConflicts(
    doctorId: string,
    startDate: Date,
    endDate: Date,
    excludeLeaveId?: string,
    statuses: leave_request_status[] = [
      leave_request_status.APPROVED,
      leave_request_status.PENDING,
    ],
    staffAssignmentId?: string | null,
  ): Promise<void> {
    const conflicts = await this.repository.findOverlappingLeaves(
      doctorId,
      startDate,
      endDate,
      statuses,
      excludeLeaveId,
      staffAssignmentId,
    );

    if (conflicts.length) {
      throw new BadRequestException({
        code: 'LEAVE_OVERLAP',
        message: 'Doctor already has a leave in this period',
      });
    }
  }

  /**
   * Detect appointment conflicts and store them (GitHub-style)
   */
  private async detectAndStoreConflicts(
    leaveId: string,
    doctorId: string,
    startDate: Date,
    endDate: Date,
  ): Promise<void> {
    const blockingStatuses: appointment_status[] = [
      appointment_status.PENDING,
      appointment_status.CONFIRMED,
      appointment_status.BOOKED,
      appointment_status.IN_PROGRESS,
    ];

    const appointments =
      await this.appointmentRepository.findDoctorAppointmentsWithSlotsInRange(
        doctorId,
        startDate,
        endDate,
        blockingStatuses,
      );

    if (appointments.length === 0) {
      return;
    }

    // Delete existing conflicts for this leave (in case of refresh)
    await this.conflictRepository.deleteConflictsForLeave(leaveId);

    // Create new conflict records
    const conflictInputs = appointments.map((apt) => ({
      leaveRequestId: leaveId,
      appointmentId: apt.id,
      appointmentDate: apt.slot?.appointmentDay?.date ?? new Date(),
      appointmentTime: apt.slot?.startTime ?? null,
    }));

    await this.conflictRepository.createConflicts(conflictInputs);
  }

  /** Approved: the days are taken from each branch's balance (leave types that use it only). */
  private async deductCreditsForLeave(
    leave: DoctorLeaveRequestEntity,
    approvedBy: string,
  ): Promise<void> {
    const startDateObj = this.normalizeDate(leave.startDate);
    const endDateObj = this.normalizeDate(leave.endDate);
    const days = leaveDays(startDateObj, endDateObj);
    const branchIds = leave.branches.map((b) => b.clinicBranchId);
    const associations = await this.doctorBranchAssociationRepository.findByDoctorId(leave.doctorId);
    const relevant = associations.filter((assoc) => branchIds.includes(assoc.branchId));
    const period = `${startDateObj.toISOString().split('T')[0]} → ${endDateObj.toISOString().split('T')[0]}`;
    await this.entityManager.transaction(async (manager) => {
      for (const association of relevant) {
        const policy = await this.leaveBalance.policyFor(association.branch.clinicId, manager);
        if (!consumesBalance(policy, leave.leaveType)) continue;
        await this.leaveBalance.post(
          { kind: 'doctor', associationId: association.id },
          { amount: -days, kind: 'debit', reason: `Congé approuvé (${leave.leaveType}, ${period})`, leaveRequestId: leave.id, by: approvedBy, doctorId: leave.doctorId },
          manager,
        );
      }
    });
  }

  /** Cancelled after approval: the days taken are given back (exactly what was taken). */
  private async reverseCreditsForLeave(
    leave: DoctorLeaveRequestEntity,
    cancelledBy: string,
  ): Promise<void> {
    const branchIds = leave.branches.map((b) => b.clinicBranchId);
    const associations = await this.doctorBranchAssociationRepository.findByDoctorId(leave.doctorId);
    const relevant = associations.filter((assoc) => branchIds.includes(assoc.branchId));
    await this.entityManager.transaction(async (manager) => {
      for (const association of relevant) {
        const original = await this.creditTransactionRepository.findDeductionForLeave(leave.id, association.id);
        if (!original || !(Number(original.change) < 0)) continue;
        await this.leaveBalance.post(
          { kind: 'doctor', associationId: association.id },
          { amount: -Number(original.change), kind: 'return', reason: 'Congé annulé : jours rendus', leaveRequestId: leave.id, reversedId: original.id, by: cancelledBy, doctorId: leave.doctorId },
          manager,
        );
      }
    });
  }

  // ═══════════════════════════════════════════════════════════════════════════
  // MAPPERS
  // ═══════════════════════════════════════════════════════════════════════════

  private mapLeaveToSummary(
    leave: DoctorLeaveRequestEntity,
  ): DoctorLeaveSummary {
    const doctor = leave.doctor ?? null;
    const clinic = leave.clinic ?? null;
    const branches = (leave.branches ?? []).map((link) => {
      const branch = link.clinicBranch ?? null;
      return {
        id: link.clinicBranchId,
        clinicId: branch?.clinicId ?? null,
        address: branch?.address ?? null,
        isMainBranch: branch?.isMainBranch ?? null,
      } as BranchInfoSummary;
    });

    return {
      id: leave.id,
      status: leave.status,
      leaveType: leave.leaveType,
      doctor: {
        id: doctor?.id ?? leave.doctorId,
        fullName: doctor?.user
          ? `${doctor.user.firstName ?? ''} ${doctor.user.lastName ?? ''}`.trim()
          : null,
        specialization: doctor?.specialization ?? null,
      },
      clinic: {
        id: clinic?.id ?? leave.clinicId ?? null,
        name: clinic?.name ?? null,
      },
      branches,
      startDate: this.toIsoString(leave.startDate),
      endDate: this.toIsoString(leave.endDate),
      createdAt: this.toIsoString(leave.createdAt),
      updatedAt: this.toIsoString(leave.updatedAt),
      approvedAt: this.toIsoString(leave.approvedAt),
      rejectionReason: leave.rejectionReason ?? null,
      reason: leave.reason ?? null,
      attachmentUrl: (leave as any).attachmentUrl ?? null,
    };
  }

  private mapConflictToSummary(
    conflict: LeaveAppointmentConflictEntity,
  ): AppointmentConflictSummary {
    const appointment = conflict.appointment;
    const user = appointment?.user;

    return {
      id: conflict.id,
      appointmentId: conflict.appointmentId,
      appointmentDate: this.toIsoString(conflict.appointmentDate),
      appointmentTime: conflict.appointmentTime,
      resolutionStatus: conflict.resolutionStatus,
      resolutionNote: conflict.resolutionNote,
      resolvedAt: this.toIsoString(conflict.resolvedAt),
      patient: user
        ? {
            id: user.id,
            fullName:
              `${user.firstName ?? ''} ${user.lastName ?? ''}`.trim() || null,
            email: user.email ?? null,
            phone: user.phoneNumber ?? null,
          }
        : null,
    };
  }

  private toIsoString(value?: Date | string | null): string | null {
    if (!value) return null;
    if (value instanceof Date) return value.toISOString();
    const parsed = new Date(value);
    return Number.isNaN(parsed.valueOf()) ? value : parsed.toISOString();
  }

  // ═══════════════════════════════════════════════════════════════════════════
  // LEAVE EARNING — done by the shared engine (LeaveBalanceService), nightly
  // ═══════════════════════════════════════════════════════════════════════════

  /** Earns what is due now (kept for the manual endpoint; the nightly run does the same). */
  async renewAllDoctorAnnualCredits(asOfDate: Date | string = new Date(), clinicId?: string) {
    const asOf = typeof asOfDate === 'string' ? new Date(asOfDate) : asOfDate;
    const r = await this.leaveBalance.accrueAll(asOf, clinicId);
    return { ...r, asOfDate: asOf.toISOString().slice(0, 10) };
  }
}

