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
    return this.repo.find({ where: { staffId }, order: { startDate: 'DESC' } });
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
      relations: ['staff', 'staff.user'],
    });
  }

  async findPendingByClinic(clinicId: string): Promise<StaffLeaveEntity[]> {
    return this.repo.find({
      where: { staff: { clinicId }, status: leave_request_status.PENDING },
      relations: ['staff', 'staff.user'],
      order: { createdAt: 'DESC' },
    });
  }

  async update(
    id: string,
    partialEntity: Partial<StaffLeaveEntity>,
  ): Promise<StaffLeaveEntity> {
    await this.repo.update(id, partialEntity);
    return this.findById(id);
  }
}
