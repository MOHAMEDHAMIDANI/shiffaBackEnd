import { Injectable, NotFoundException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { ClinicEntity } from './entity/clinic.entity';
import { CreateClinicDto } from './dto/create-clinic.dto';
import { UpdateClinicDto } from './dto/update-clinic.dto';

@Injectable()
export class ClinicService {
  constructor(
    @InjectRepository(ClinicEntity, 'globalDB')
    private readonly repo: Repository<ClinicEntity>,
  ) {}

  async create(dto: CreateClinicDto): Promise<ClinicEntity> {
    const entity = this.repo.create(dto as any);
    return this.repo.save(entity as any);
  }

  async findAll(): Promise<ClinicEntity[]> {
    return this.repo.find({ order: { createdAt: 'DESC' } });
  }

  async findOne(id: string): Promise<ClinicEntity> {
    const found = await this.repo.findOne({ where: { id } });
    if (!found) throw new NotFoundException('Clinic not found');
    return found;
  }

  async update(id: string, dto: UpdateClinicDto): Promise<ClinicEntity> {
    const existing = await this.findOne(id);
    Object.assign(existing, dto);
    return this.repo.save(existing);
  }

  async remove(id: string): Promise<void> {
    const res = await this.repo.delete(id);
    if (!res.affected) throw new NotFoundException('Clinic not found');
  }
}
