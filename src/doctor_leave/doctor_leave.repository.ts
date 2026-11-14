import { Injectable, NotFoundException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { In, Repository } from 'typeorm';
import { DoctorLeaveRequestEntity } from './entity/doctor_leave.entity';
import { leave_request_status } from 'src/common/enum/all.enum';

@Injectable()
export class DoctorLeaveRepository {
  constructor(
    @InjectRepository(DoctorLeaveRequestEntity)
    private readonly repository: Repository<DoctorLeaveRequestEntity>,
  ) {}

  async create(
    payload: Partial<DoctorLeaveRequestEntity>,
  ): Promise<DoctorLeaveRequestEntity> {
    const entity = this.repository.create(payload);
    return this.repository.save(entity);
  }

  async findOne(id: string): Promise<DoctorLeaveRequestEntity> {
    const leave = await this.repository.findOne({
      where: { id },
      relations: ['branches'],
    });
    if (!leave) throw new NotFoundException('Doctor leave request not found');
    return leave;
  }

  async findOneWithRelations(id: string): Promise<DoctorLeaveRequestEntity> {
    const leave = await this.repository.findOne({
      where: { id },
      relations: ['doctor', 'clinic', 'branches', 'branches.clinicBranch'],
    });
    if (!leave) throw new NotFoundException('Doctor leave request not found');
    return leave;
  }

  async findByDoctorIds(
    doctorIds: string[],
    status?: leave_request_status,
  ): Promise<DoctorLeaveRequestEntity[]> {
    if (!doctorIds.length) return [];

    return this.repository.find({
      where: {
        doctorId: In(doctorIds),
        ...(status ? { status } : {}),
      },
      relations: ['doctor', 'clinic', 'branches', 'branches.clinicBranch'],
      order: { startDate: 'DESC' },
    });
  }

  async findByDoctorIdsPaginated(
    doctorIds: string[],
    status: leave_request_status | undefined,
    skip: number,
    take: number,
  ): Promise<{ data: DoctorLeaveRequestEntity[]; total: number }> {
    if (!doctorIds.length) {
      return { data: [], total: 0 };
    }

    const query = this.repository
      .createQueryBuilder('leave')
      .leftJoinAndSelect('leave.doctor', 'doctor')
      .leftJoinAndSelect('doctor.user', 'user')
      .leftJoinAndSelect('leave.clinic', 'clinic')
      .leftJoinAndSelect('leave.branches', 'leaveBranch')
      .leftJoinAndSelect('leaveBranch.clinicBranch', 'clinicBranch')
      .where('leave.doctorId IN (:...doctorIds)', { doctorIds });

    if (status) {
      query.andWhere('leave.status = :status', { status });
    }

    query
      .orderBy('leave.startDate', 'DESC')
      .addOrderBy('leave.createdAt', 'DESC')
      .skip(skip)
      .take(take);

    const [data, total] = await query.getManyAndCount();
    return { data, total };
  }

  async findByOwnerClinicsOrDoctorsPaginated(
    clinicIds: string[],
    doctorIds: string[],
    status: leave_request_status | undefined,
    skip: number,
    take: number,
    branchId?: string,
  ): Promise<{ data: DoctorLeaveRequestEntity[]; total: number }> {
    if (!clinicIds.length && !doctorIds.length) {
      return { data: [], total: 0 };
    }

    const query = this.repository
      .createQueryBuilder('leave')
      .leftJoinAndSelect('leave.doctor', 'doctor')
      .leftJoinAndSelect('doctor.user', 'user')
      .leftJoinAndSelect('leave.clinic', 'clinic')
      .leftJoinAndSelect('leave.branches', 'leaveBranch')
      .leftJoinAndSelect('leaveBranch.clinicBranch', 'clinicBranch');

    if (clinicIds.length && doctorIds.length) {
      query.where(
        '(leave.clinicId IN (:...clinicIds) OR leave.doctorId IN (:...doctorIds))',
        { clinicIds, doctorIds },
      );
    } else if (clinicIds.length) {
      query.where('leave.clinicId IN (:...clinicIds)', { clinicIds });
    } else {
      query.where('leave.doctorId IN (:...doctorIds)', { doctorIds });
    }

    if (branchId) {
      query.andWhere(
        `(
          leave.branchId = :branchId
          OR EXISTS (
            SELECT 1 FROM doctor_leave_branch dlb
            WHERE dlb.leave_id = leave.id AND dlb.clinic_branch_id = :branchId
          )
          OR (
            leave.branchId IS NULL
            AND NOT EXISTS (
              SELECT 1 FROM doctor_leave_branch dlb2
              WHERE dlb2.leave_id = leave.id
            )
          )
        )`,
        { branchId },
      );
    }

    if (status) {
      query.andWhere('leave.status = :status', { status });
    }

    query
      .orderBy('leave.startDate', 'DESC')
      .addOrderBy('leave.createdAt', 'DESC')
      .skip(skip)
      .take(take);

    const [data, total] = await query.getManyAndCount();
    return { data, total };
  }

  async update(
    id: string,
    updates: Partial<DoctorLeaveRequestEntity>,
  ): Promise<DoctorLeaveRequestEntity> {
    await this.repository.update({ id }, updates);
    return this.findOneWithRelations(id);
  }

  async findOverlappingLeaves(
    doctorId: string,
    startDate: Date,
    endDate: Date,
    statuses: leave_request_status[],
    excludeLeaveId?: string,
    staffAssignmentId?: string | null,
  ): Promise<DoctorLeaveRequestEntity[]> {
    if (!statuses.length) {
      return [];
    }

    const query = this.repository
      .createQueryBuilder('leave')
      .where('leave.doctorId = :doctorId', { doctorId })
      .andWhere('leave.startDate <= :endDate', { endDate })
      .andWhere('leave.endDate >= :startDate', { startDate })
      .andWhere('leave.status IN (:...statuses)', { statuses });

    if (staffAssignmentId) {
      query.andWhere(
        '(leave.staffAssignmentId IS NULL OR leave.staffAssignmentId = :staffAssignmentId)',
        { staffAssignmentId },
      );
    } else {
      // If it's a global leave, it overlaps with everything, so we don't need a filter.
      // But if we want a global leave to conflict with ANY existing leave, we don't filter by assignment.
    }

    if (excludeLeaveId) {
      query.andWhere('leave.id <> :excludeLeaveId', { excludeLeaveId });
    }

    return query.getMany();
  }

  async findLeavesWithBranchesInRange(
    doctorId: string,
    startDate: Date,
    endDate: Date,
    statuses: leave_request_status[],
  ): Promise<DoctorLeaveRequestEntity[]> {
    if (!statuses.length) {
      return [];
    }

    return this.repository
      .createQueryBuilder('leave')
      .leftJoinAndSelect('leave.branches', 'leaveBranch')
      .leftJoinAndSelect('leaveBranch.clinicBranch', 'clinicBranch')
      .where('leave.doctorId = :doctorId', { doctorId })
      .andWhere('leave.startDate <= :endDate', { endDate })
      .andWhere('leave.endDate >= :startDate', { startDate })
      .andWhere('leave.status IN (:...statuses)', { statuses })
      .getMany();
  }
}
