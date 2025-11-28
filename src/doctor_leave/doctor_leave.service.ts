import {
  BadRequestException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { DoctorLeaveRepository } from './doctor_leave.repository';
import { CreateDoctorLeaveRequestDto } from './dto/create-doctor_leave.dto';
import { DoctorLeaveRequestEntity } from './entity/doctor_leave.entity';
import {
  leave_request_status,
  leave_type,
  role_type,
  appointment_status,
} from 'src/common/enum/all.enum';
import { DoctorClinicRepository } from 'src/doctor_clinic/doctor_clinic.repository';
import { DoctorRepository } from 'src/doctor/doctor.repository';
import { ClinicOwnerRepository } from 'src/clinic_owner/clinic_owner.repository';
import { ClinicOwnerEntity } from 'src/clinic_owner/entity/clinic_owner.entity';
import { ReviewDoctorLeaveRequestDto } from './dto/review-doctor_leave.dto';
import { DoctorLeaveBranchRepository } from './doctor_leave_branch.repository';
import { DoctorClinicEntity } from 'src/doctor_clinic/entity/doctor_clinic.entity';
import { AppointmentRepository } from 'src/appointment/repositories/appointment.repository';

interface RequestUser {
  sub?: string;
  role?: role_type;
}

interface OwnerContext {
  owner: ClinicOwnerEntity;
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
}

export interface PaginatedDoctorLeaveResponse {
  page: number;
  limit: number;
  total: number;
  totalPages: number;
  data: DoctorLeaveSummary[];
}

@Injectable()
export class DoctorLeaveService {
  constructor(
    private readonly repository: DoctorLeaveRepository,
    private readonly leaveBranchRepository: DoctorLeaveBranchRepository,
    private readonly doctorClinicRepository: DoctorClinicRepository,
    private readonly doctorRepository: DoctorRepository,
    private readonly clinicOwnerRepository: ClinicOwnerRepository,
    private readonly appointmentRepository: AppointmentRepository,
  ) {}

  async create(
    dto: CreateDoctorLeaveRequestDto,
    requester: RequestUser,
  ): Promise<DoctorLeaveSummary> {
    const { startDate, endDate } = this.parseDateRange(
      dto.startDate,
      dto.endDate,
    );

    const doctor = await this.doctorRepository.findOne(dto.doctorId);
    let assignments =
      await this.doctorClinicRepository.findAssignmentsForDoctor(dto.doctorId);

    const branchAssignmentMap = new Map<string, DoctorClinicEntity>();
    assignments.forEach((assignment) => {
      if (assignment.clinicBranchId) {
        branchAssignmentMap.set(assignment.clinicBranchId, assignment);
      }
    });

    if (!branchAssignmentMap.size) {
      throw new BadRequestException(
        'Doctor is not assigned to any clinic branches',
      );
    }

    const uniqueBranchIds = [...new Set(dto.clinicBranchIds)];
    uniqueBranchIds.forEach((branchId) => {
      if (!branchAssignmentMap.has(branchId)) {
        throw new ForbiddenException(
          'Doctor is not assigned to one of the selected branches',
        );
      }
    });

    let clinicId = dto.clinicId ?? doctor.primaryClinicId ?? null;
    let ownerContext: OwnerContext | null = null;

    if (requester?.role === role_type.CLINIC_OWNER) {
      ownerContext = await this.resolveOwnerContext(requester.sub);
      const ownership = await this.assertDoctorOwnership(
        dto.doctorId,
        ownerContext,
        assignments,
      );
      assignments = ownership.assignments;

      if (clinicId && !ownerContext.clinicIds.has(clinicId)) {
        throw new ForbiddenException('Clinic not owned by this clinic owner');
      }

      clinicId = clinicId ?? ownership.defaultClinicId;

      uniqueBranchIds.forEach((branchId) => {
        if (!ownerContext?.branchToClinic.has(branchId)) {
          throw new ForbiddenException(
            'Clinic branch not owned by this clinic owner',
          );
        }
      });
    }

    const branchClinicIds = uniqueBranchIds.map((branchId) => {
      const assignment = branchAssignmentMap.get(branchId);
      if (assignment?.clinicId) {
        return assignment.clinicId;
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

    await this.ensureNoLeaveConflicts(dto.doctorId, startDate, endDate);
    await this.ensureNoAppointmentConflicts(dto.doctorId, startDate, endDate);

    const created = await this.repository.create({
      doctorId: dto.doctorId,
      clinicId,
      startDate,
      endDate,
      reason: dto.reason ?? null,
      leaveType: dto.leaveType ?? leave_type.SICK,
      status: leave_request_status.PENDING,
      approvedById: null,
      approvedAt: null,
      rejectionReason: null,
    });

    await this.leaveBranchRepository.replaceLeaveBranches(
      created.id,
      uniqueBranchIds,
    );

    const withRelations = await this.repository.findOneWithRelations(
      created.id,
    );
    return this.mapLeaveToSummary(withRelations);
  }

  async findForOwner(
    ownerId: string,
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

    const ownerContext = await this.resolveOwnerContext(ownerId);

    const clinicIds = [...ownerContext.clinicIds];

    const doctorIdsFromAssignments =
      await this.doctorClinicRepository.findDoctorIdsByClinicIds(clinicIds);
    const doctorIdsFromPrimary =
      await this.doctorRepository.findIdsByPrimaryClinicIds(clinicIds);

    const doctorIds = [
      ...new Set([...doctorIdsFromAssignments, ...doctorIdsFromPrimary]),
    ];

    if (!doctorIds.length) {
      return {
        page: safePage,
        limit: safeLimit,
        total: 0,
        totalPages: 0,
        data: [],
      };
    }

    const skip = (safePage - 1) * safeLimit;
    const { data, total } = await this.repository.findByDoctorIdsPaginated(
      doctorIds,
      status,
      skip,
      safeLimit,
    );

    return {
      page: safePage,
      limit: safeLimit,
      total,
      totalPages: total === 0 ? 0 : Math.ceil(total / safeLimit),
      data: data.map((leave) => this.mapLeaveToSummary(leave)),
    };
  }

  async approve(leaveId: string, ownerId: string): Promise<DoctorLeaveSummary> {
    const ownerContext = await this.resolveOwnerContext(ownerId);
    const leave = await this.repository.findOne(leaveId);

    await this.assertDoctorOwnership(leave.doctorId, ownerContext);

    await this.ensureNoLeaveConflicts(
      leave.doctorId,
      leave.startDate,
      leave.endDate,
      leave.id,
      [leave_request_status.APPROVED],
    );

    await this.ensureNoAppointmentConflicts(
      leave.doctorId,
      leave.startDate,
      leave.endDate,
    );

    const updated = await this.repository.update(leaveId, {
      status: leave_request_status.APPROVED,
      approvedById: ownerContext.owner.userId,
      approvedAt: new Date(),
      rejectionReason: null,
    });

    return this.mapLeaveToSummary(updated);
  }

  async reject(
    leaveId: string,
    ownerId: string,
    dto: ReviewDoctorLeaveRequestDto,
  ): Promise<DoctorLeaveSummary> {
    const ownerContext = await this.resolveOwnerContext(ownerId);
    const leave = await this.repository.findOne(leaveId);

    await this.assertDoctorOwnership(leave.doctorId, ownerContext);

    const updated = await this.repository.update(leaveId, {
      status: leave_request_status.REJECTED,
      approvedById: ownerContext.owner.userId,
      approvedAt: new Date(),
      rejectionReason: dto.rejectionReason ?? null,
    });

    return this.mapLeaveToSummary(updated);
  }

  private parseDateRange(start: string, end: string) {
    const startDate = new Date(start);
    const endDate = new Date(end);

    if (Number.isNaN(startDate.valueOf()) || Number.isNaN(endDate.valueOf())) {
      throw new BadRequestException('Invalid date range');
    }

    if (endDate < startDate) {
      throw new BadRequestException('End date must be after start date');
    }

    startDate.setHours(0, 0, 0, 0);
    endDate.setHours(23, 59, 59, 999);

    return { startDate, endDate };
  }

  private async resolveOwnerContext(ownerId?: string): Promise<OwnerContext> {
    if (!ownerId) {
      throw new ForbiddenException('Clinic owner context is required');
    }

    const owner = await this.clinicOwnerRepository.findOneById(ownerId);
    if (!owner) throw new NotFoundException('Clinic owner not found');

    if (!owner.clinics?.length) {
      throw new BadRequestException('Clinic owner does not own any clinics');
    }

    const clinicIds = new Set(owner.clinics.map((clinic) => clinic.id));
    const branchToClinic = new Map<string, string>();

    owner.clinics.forEach((clinic) => {
      clinic.branches?.forEach((branch) => {
        branchToClinic.set(branch.id, clinic.id);
      });
    });

    return { owner, clinicIds, branchToClinic };
  }

  private async assertDoctorOwnership(
    doctorId: string,
    ownerContext: OwnerContext,
    preloadedAssignments?: DoctorClinicEntity[],
  ): Promise<{
    defaultClinicId: string | null;
    assignments: DoctorClinicEntity[];
  }> {
    const doctor = await this.doctorRepository.findOne(doctorId);
    const assignments =
      preloadedAssignments ??
      (await this.doctorClinicRepository.findAssignmentsForDoctor(doctorId));

    const clinicIds = new Set<string>();
    if (doctor.primaryClinicId) {
      clinicIds.add(doctor.primaryClinicId);
    }
    assignments.forEach((assignment) => clinicIds.add(assignment.clinicId));

    const isLinkedToOwner = [...clinicIds].some((clinicId) =>
      ownerContext.clinicIds.has(clinicId),
    );

    if (!isLinkedToOwner) {
      throw new ForbiddenException('Doctor not associated with your clinics');
    }

    const defaultClinicId =
      doctor.primaryClinicId ?? assignments[0]?.clinicId ?? null;

    return { defaultClinicId, assignments };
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
  ): Promise<void> {
    const conflicts = await this.repository.findOverlappingLeaves(
      doctorId,
      startDate,
      endDate,
      statuses,
      excludeLeaveId,
    );

    if (conflicts.length) {
      throw new BadRequestException(
        'Doctor already has a leave in this period',
      );
    }
  }

  private async ensureNoAppointmentConflicts(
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

    const count =
      await this.appointmentRepository.countDoctorAppointmentsInRange(
        doctorId,
        startDate,
        endDate,
        blockingStatuses,
      );

    if (count > 0) {
      throw new BadRequestException(
        'Doctor has scheduled appointments during the requested leave period',
      );
    }
  }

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
        fullName: doctor?.fullName ?? null,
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
    };
  }

  private toIsoString(value?: Date | string | null): string | null {
    if (!value) {
      return null;
    }

    if (value instanceof Date) {
      return value.toISOString();
    }

    const parsed = new Date(value);
    return Number.isNaN(parsed.valueOf()) ? value : parsed.toISOString();
  }
}
