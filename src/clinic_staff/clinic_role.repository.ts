import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { ClinicRoleEntity } from './entity/clinic_role.entity';

@Injectable()
export class ClinicRoleRepository {
  constructor(
    @InjectRepository(ClinicRoleEntity)
    private readonly repo: Repository<ClinicRoleEntity>,
  ) {}

  async create(data: Partial<ClinicRoleEntity>): Promise<ClinicRoleEntity> {
    const role = this.repo.create(data);
    return this.repo.save(role);
  }

  async findAllByClinic(clinicId: string): Promise<ClinicRoleEntity[]> {
    return this.repo.find({
      where: { clinicId },
      order: { createdAt: 'DESC' },
    });
  }

  async findById(id: string): Promise<ClinicRoleEntity | null> {
    return this.repo.findOne({ where: { id } });
  }

  async update(
    id: string,
    data: Partial<ClinicRoleEntity>,
  ): Promise<ClinicRoleEntity> {
    await this.repo.update(id, data);
    return this.findById(id);
  }

  async delete(id: string): Promise<void> {
    await this.repo.delete(id);
  }
}
