import { Injectable, NotFoundException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { ClinicEntity } from './entity/clinic.entity';
import { CreateClinicDto } from './dto/create-clinic.dto';
import { UpdateClinicDto } from './dto/update-clinic.dto';

@Injectable()
export class ClinicRepository {
  constructor(
    @InjectRepository(ClinicEntity, 'globalDB')
    private readonly repository: Repository<ClinicEntity>,
  ) {}

  async create(dto: CreateClinicDto): Promise<ClinicEntity> {
    const entity = this.repository.create(dto as any);
    return this.repository.save(entity as any);
  }

  async findAll(): Promise<ClinicEntity[]> {
    return this.repository.find({ order: { createdAt: 'DESC' } });
  }

  async findOne(id: string): Promise<ClinicEntity> {
    const found = await this.repository.findOne({ where: { id } });
    if (!found) throw new NotFoundException('Clinic not found');
    return found;
  }

  async update(id: string, dto: UpdateClinicDto): Promise<ClinicEntity> {
    const existing = await this.findOne(id);
    Object.assign(existing, dto);
    return this.repository.save(existing);
  }

  async remove(id: string): Promise<void> {
    const res = await this.repository.delete(id);
    if (!res.affected) throw new NotFoundException('Clinic not found');
  }
}
