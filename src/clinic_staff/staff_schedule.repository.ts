import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { StaffScheduleEntity } from './entity/staff_schedule.entity';

@Injectable()
export class StaffScheduleRepository {
  constructor(
    @InjectRepository(StaffScheduleEntity)
    private readonly repo: Repository<StaffScheduleEntity>,
  ) {}

  async create(
    data: Partial<StaffScheduleEntity>,
  ): Promise<StaffScheduleEntity> {
    const schedule = this.repo.create(data);
    return this.repo.save(schedule);
  }

  async findByStaffId(staffId: string): Promise<StaffScheduleEntity[]> {
    return this.repo.find({ where: { staffId }, order: { dayOfWeek: 'ASC' } });
  }

  async update(
    id: string,
    data: Partial<StaffScheduleEntity>,
  ): Promise<StaffScheduleEntity> {
    await this.repo.update(id, data);
    return this.repo.findOne({ where: { id } });
  }

  async delete(id: string): Promise<void> {
    await this.repo.delete(id);
  }

  async findByIdWithStaff(id: string): Promise<StaffScheduleEntity | null> {
    return this.repo.findOne({
      where: { id },
      relations: ['staff'],
    });
  }
}
