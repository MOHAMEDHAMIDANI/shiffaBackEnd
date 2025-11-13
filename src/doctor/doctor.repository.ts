import { Injectable, NotFoundException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { In, Repository } from 'typeorm';
import { DoctorEntity } from './entity/doctor.entity';
import { CreateDoctorDto } from './dto/create-doctor.dto';
import { UpdateDoctorDto } from './dto/update-doctor.dto';

@Injectable()
export class DoctorRepository {
  constructor(
    @InjectRepository(DoctorEntity)
    private readonly repository: Repository<DoctorEntity>,
  ) {}

  async create(dto: CreateDoctorDto): Promise<DoctorEntity> {
    const entity = this.repository.create(dto as any);
    return this.repository.save(entity as any);
  }

  async findAll(): Promise<DoctorEntity[]> {
    return this.repository.find({ order: { createdAt: 'DESC' } });
  }

  async findOne(id: string): Promise<DoctorEntity> {
    const found = await this.repository.findOne({ where: { id } });
    if (!found) throw new NotFoundException('Doctor not found');
    return found;
  }

  async update(id: string, dto: UpdateDoctorDto): Promise<DoctorEntity> {
    const existing = await this.findOne(id);
    Object.assign(existing, dto);
    return this.repository.save(existing);
  }

  async remove(id: string): Promise<void> {
    const res = await this.repository.delete(id);
    if (!res.affected) throw new NotFoundException('Doctor not found');
  }

  async findIdsByPrimaryClinicIds(clinicIds: string[]): Promise<string[]> {
    if (!clinicIds.length) return [];

    const doctors = await this.repository.find({
      where: { primaryClinicId: In(clinicIds) },
      select: ['id'],
    });

    return doctors.map((doctor) => doctor.id);
  }
}
