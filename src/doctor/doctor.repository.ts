import { Injectable, Logger, NotFoundException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { In, Repository } from 'typeorm';
import { DoctorEntity } from './entity/doctor.entity';
import { CreateDoctorDto } from './dto/create-doctor.dto';
import { UpdateDoctorDto } from './dto/update-doctor.dto';
import { UserEntity } from 'src/user/entity/user.entity';
import { v4 as uuidv4 } from 'uuid';
@Injectable()
export class DoctorRepository {
  constructor(
    @InjectRepository(DoctorEntity)
    private readonly repository: Repository<DoctorEntity>,
  ) {}
  logger = new Logger(DoctorRepository.name);
  async create(user: UserEntity, dto: CreateDoctorDto): Promise<DoctorEntity> {
    this.logger.log(
      `Creating doctor for user: ${user?.id} with name: ${user?.firstName} ${user?.lastName} and primaryBranchId: ${dto.primaryBranchId} and branchIds: ${dto.branchIds} and isVerified: ${dto.isVerified} `,
    );
    const entity = this.repository.create({
      id: uuidv4(),
      ...dto,
      user: user,
      userId: user?.id,
    });

    const saved = await this.repository.save(entity);
    return saved as DoctorEntity;
  }

  async findAll(): Promise<DoctorEntity[]> {
    return this.repository.find({
      order: { createdAt: 'DESC' },
      relations: [
        'primaryBranch', 
        'primaryBranch.clinic', 
        'user',
        'associations',
        'associations.branch',
        'associations.branch.clinic',
      ],
    });
  }
  async findOne(id: string): Promise<DoctorEntity> {
    const found = await this.repository.findOne({
      where: { id: id },
      relations: [
        'primaryBranch',
        'primaryBranch.clinic',
        'user',
        'associations',
        'associations.branch',
        'associations.branch.clinic',
      ],
    });
    console.log(`Finding doctor with ID ${id}:`, found);
    if (!found) throw new NotFoundException('Doctor not found');
    return found;
  }
  async findOneByUserId(id: string): Promise<DoctorEntity> {
    const found = await this.repository.findOne({
      where: { userId: id },
      relations: [
        'primaryBranch',
        'primaryBranch.clinic',
        'user',
        'associations',
        'associations.branch',
        'associations.branch.clinic',
      ],
    });
    if (!found) throw new NotFoundException('Doctor not found');
    return found;
  }

  async update(id: string, dto: UpdateDoctorDto): Promise<DoctorEntity> {
    const existing = await this.findOneByUserId(id);
    Object.assign(existing, dto);
    return this.repository.save(existing);
  }

  async updateByDoctorId(
    doctorId: string,
    attrs: Partial<DoctorEntity>,
  ): Promise<void> {
    await this.repository.update({ id: doctorId }, attrs);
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
      .innerJoin('doctor.associations', 'association')
      .innerJoin('association.branch', 'branch')
      .innerJoin('branch.clinic', 'clinic')
      .where('clinic.id IN (:...clinicIds)', { clinicIds })
      .andWhere('association.isActive = :isActive', { isActive: true })
      .select(['doctor.id'])
      .getMany();
    return doctors.map((doctor) => doctor.id);
  }

  // 🆕 NEW: Find doctors by branch IDs
  async findIdsByBranchIds(branchIds: string[]): Promise<string[]> {
    if (!branchIds.length) return [];

    const doctors = await this.repository
      .createQueryBuilder('doctor')
      .innerJoin('doctor.associations', 'association')
      .innerJoin('association.branch', 'branch')
      .where('branch.id IN (:...branchIds)', { branchIds })
      .andWhere('association.isActive = :isActive', { isActive: true })
      .select(['doctor.id'])
      .getMany();

    return doctors.map((doctor) => doctor.id);
  }

  // 🆕 NEW: Find doctors with their branch associations
  async findWithBranches(doctorId: string): Promise<DoctorEntity | null> {
    return this.repository.findOne({
      where: { id: doctorId },
      relations: [
        'user',
        'associations',
        'associations.branch',
        'associations.branch.clinic',
        'primaryBranch',
        'primaryBranch.clinic',
      ],
    });
  }

  async findByUserId(userId: string): Promise<DoctorEntity | null> {
    return this.repository.findOne({
      where: { userId },
      relations: [
        'associations',
        'associations.branch',
        'associations.branch.clinic',
        'primaryBranch',
        'primaryBranch.clinic',
        'user',
      ],
    });
  }

  /**
   * Find all doctors with their clinic and branch associations.
   * Used for search indexing — indexes all doctors, not just verified ones.
   * The search query / frontend can filter by isVerified if needed.
   */
  async findAllActive(): Promise<DoctorEntity[]> {
    return this.repository.find({
      relations: [
        'primaryBranch',
        'primaryBranch.clinic',
        'associations',
        'associations.branch',
        'associations.branch.clinic',
        'user',
      ],
      order: { createdAt: 'DESC' },
    });
  }

  async save ( doctor: DoctorEntity): Promise<DoctorEntity> {
    return this.repository.save(doctor);
  }
}
