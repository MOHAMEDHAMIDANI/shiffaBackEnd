import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { StaffLeaveEntity } from './entity/staff_leave.entity';
import { leave_request_status } from 'src/common/enum/all.enum';

@Injectable()
export class StaffLeaveRepository {
  constructor(
    @InjectRepository(StaffLeaveEntity)
    private readonly repo: Repository<StaffLeaveEntity>,
  ) {}

  async create(data: Partial<StaffLeaveEntity>): Promise<StaffLeaveEntity> {
    const leave = this.repo.create(data);
    return this.repo.save(leave);
  }

  async findByStaffId(staffId: string): Promise<StaffLeaveEntity[]> {
    return this.repo.find({
      where: { staffId },
      relations: ['staff', 'staff.user', 'branch'],
      order: { startDate: 'DESC' },
    });
  }

  async updateStatus(
    id: string,
    status: any,
    approvedById: string,
    reason?: string,
  ): Promise<void> {
    await this.repo.update(id, {
      status,
      approvedById,
      ...(reason && { rejectionReason: reason }),
    });
  }

  async findById(id: string): Promise<StaffLeaveEntity> {
    return this.repo.findOne({
      where: { id },
      relations: ['staff', 'staff.user', 'branch'],
    });
  }

  async findPendingByClinic(
    clinicId: string,
    branchId?: string,
  ): Promise<StaffLeaveEntity[]> {
    const qb = this.repo
      .createQueryBuilder('leave')
      .innerJoinAndSelect('leave.staff', 'staff')
      .leftJoinAndSelect('staff.user', 'user')
      .leftJoinAndSelect('leave.branch', 'branch')
      .leftJoin('branch.clinic', 'branchClinic')
      .leftJoin('staff.clinic', 'staffClinic')
      .where(
        '(staff.clinicId = :clinicId OR branch.clinicId = :clinicId OR branchClinic.id = :clinicId OR staffClinic.parentClinicId = :clinicId)',
        { clinicId },
      )
      .andWhere('leave.status = :status', {
        status: leave_request_status.PENDING,
      });

    if (branchId) {
      qb.andWhere(
        `(
          leave.branchId = :branchId
          OR (
            leave.branchId IS NULL
            AND (
              staff.branchId = :branchId
              OR (
                staff.branchId IS NULL
                AND NOT EXISTS (
                  SELECT 1 FROM staff_branch_associations sba
                  WHERE sba.staff_id = staff.id
                )
              )
              OR EXISTS (
                SELECT 1 FROM staff_branch_associations sba
                WHERE sba.staff_id = staff.id
                  AND sba.branch_id = :branchId
              )
            )
          )
        )`,
        { branchId },
      );
    }

    return qb.orderBy('leave.createdAt', 'DESC').getMany();
  }

  async findAllByClinic(
    clinicId: string,
    status?: string,
    branchId?: string,
  ): Promise<StaffLeaveEntity[]> {
    const qb = this.repo
      .createQueryBuilder('leave')
      .innerJoinAndSelect('leave.staff', 'staff')
      .leftJoinAndSelect('staff.user', 'user')
      .leftJoinAndSelect('leave.branch', 'branch')
      .leftJoin('branch.clinic', 'branchClinic')
      .leftJoin('staff.clinic', 'staffClinic')
      .where(
        '(staff.clinicId = :clinicId OR branch.clinicId = :clinicId OR branchClinic.id = :clinicId OR staffClinic.parentClinicId = :clinicId)',
        { clinicId },
      );

    if (status) {
      qb.andWhere('leave.status = :status', { status });
    }

    if (branchId) {
      qb.andWhere(
        `(
          leave.branchId = :branchId
          OR (
            leave.branchId IS NULL
            AND (
              staff.branchId = :branchId
              OR (
                staff.branchId IS NULL
                AND NOT EXISTS (
                  SELECT 1 FROM staff_branch_associations sba
                  WHERE sba.staff_id = staff.id
                )
              )
              OR EXISTS (
                SELECT 1 FROM staff_branch_associations sba
                WHERE sba.staff_id = staff.id
                  AND sba.branch_id = :branchId
              )
            )
          )
        )`,
        { branchId },
      );
    }

    return qb.orderBy('leave.createdAt', 'DESC').getMany();
  }

  async update(
    id: string,
    partialEntity: Partial<StaffLeaveEntity>,
  ): Promise<StaffLeaveEntity> {
    await this.repo.update(id, partialEntity);
    return this.findById(id);
  }
}

