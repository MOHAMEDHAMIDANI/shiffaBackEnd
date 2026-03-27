import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository, FindOneOptions, FindManyOptions } from 'typeorm';
import { ClinicStaffEntity } from './entity/clinic_staff.entity';

@Injectable()
export class ClinicStaffRepository {
  constructor(
    @InjectRepository(ClinicStaffEntity)
    private readonly repo: Repository<ClinicStaffEntity>,
  ) {}

  async create(data: Partial<ClinicStaffEntity>): Promise<ClinicStaffEntity> {
    const staff = this.repo.create(data);
    return this.repo.save(staff);
  }

  async findOne(
    options: FindOneOptions<ClinicStaffEntity>,
  ): Promise<ClinicStaffEntity> {
    return this.repo.findOne(options);
  }

  async find(
    options: FindManyOptions<ClinicStaffEntity>,
  ): Promise<ClinicStaffEntity[]> {
    return this.repo.find(options);
  }

  async findAll(): Promise<ClinicStaffEntity[]> {
    return this.repo.find();
  }

  async update(
    id: string,
    data: Partial<ClinicStaffEntity>,
  ): Promise<ClinicStaffEntity> {
    await this.repo.update(id, data);
    return this.findOne({ where: { id }, relations: ['user', 'branch'] });
  }

  async delete(id: string): Promise<void> {
    await this.repo.delete(id);
  }

  async findByClinicAndUser(
    clinicId: string,
    userId: string,
  ): Promise<ClinicStaffEntity> {
    return this.repo.findOne({ where: { clinicId, userId } });
  }

  async findByClinic(
    clinicId: string,
    page: number = 1,
    limit: number = 50,
    branchId?: string,
  ): Promise<{
    data: ClinicStaffEntity[];
    total: number;
    page: number;
    limit: number;
  }> {
    const where: any = { clinicId };
    if (branchId) {
      where.branchId = branchId;
    }
    const [data, total] = await this.repo.findAndCount({
      where,
      relations: ['user', 'branch'],
      order: { createdAt: 'DESC' },
      skip: (page - 1) * limit,
      take: limit,
    });
    return { data, total, page, limit };
  }

  async findByUser(userId: string): Promise<ClinicStaffEntity[]> {
    return this.repo.find({
      where: { userId },
      relations: ['clinic', 'branch'],
      // user relation is eager, customRole is eager
    });
  }
}
