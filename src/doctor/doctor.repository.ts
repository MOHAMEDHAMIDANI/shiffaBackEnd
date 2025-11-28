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
  ) { }

  async create(dto: CreateDoctorDto): Promise<DoctorEntity> {
    const entity = this.repository.create(dto);
    return this.repository.save(entity as any);
  }

  async findAll(): Promise<DoctorEntity[]> {
    return this.repository.find({
      order: { createdAt: 'DESC' },
      relations: ['primaryBranch', 'primaryBranch.clinic', 'user']
    });
  }

  async findOne(id: string): Promise<DoctorEntity> {
    const found = await this.repository.findOne({
      where: { id },
      relations: ['primaryBranch', 'primaryBranch.clinic', 'user', 'branches', 'branches.clinic']
    });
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

  // 🆕 UPDATED: Find doctors by clinic IDs through their branch associations
  async findIdsByClinicIds(clinicIds: string[]): Promise<string[]> {
    if (!clinicIds.length) return [];

    const doctors = await this.repository
      .createQueryBuilder('doctor')
      .innerJoin('doctor.branches', 'branch')
      .innerJoin('branch.clinic', 'clinic')
      .where('clinic.id IN (:...clinicIds)', { clinicIds })
      .andWhere('doctor.isVerified = :isVerified', { isVerified: true })
      .select(['doctor.id'])
      .getMany();

    return doctors.map((doctor) => doctor.id);
  }

  // 🆕 NEW: Find doctors by branch IDs
  async findIdsByBranchIds(branchIds: string[]): Promise<string[]> {
    if (!branchIds.length) return [];

    const doctors = await this.repository
      .createQueryBuilder('doctor')
      .innerJoin('doctor.branches', 'branch')
      .where('branch.id IN (:...branchIds)', { branchIds })
      .andWhere('doctor.isVerified = :isVerified', { isVerified: true })
      .select(['doctor.id'])
      .getMany();

    return doctors.map((doctor) => doctor.id);
  }

  // 🆕 NEW: Find doctors with their branch associations
  async findWithBranches(doctorId: string): Promise<DoctorEntity | null> {
    return this.repository.findOne({
      where: { id: doctorId },
      relations: ['branches', 'branches.clinic', 'primaryBranch', 'primaryBranch.clinic']
    });
  }
}