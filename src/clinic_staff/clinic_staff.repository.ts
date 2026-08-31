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
    return this.repo
      .createQueryBuilder('s')
      .leftJoinAndSelect('s.user', 'user')
      .leftJoinAndSelect('s.branch', 'branch')
      .where('s.userId = :userId', { userId })
      .andWhere(
        `(
          s.clinicId = :clinicId
          OR EXISTS (
            SELECT 1 FROM staff_branch_associations sba
            INNER JOIN clinic_branch cb ON cb.id = sba.branch_id
            WHERE sba.staff_id = s.id AND cb.clinic_id = :clinicId
          )
        )`,
        { clinicId },
      )
      .getOne();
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
    const qb = this.repo
      .createQueryBuilder('s')
      .leftJoinAndSelect('s.user', 'user')
      .leftJoinAndSelect('s.branch', 'branch')
      .where(
        `(
          s.clinicId = :clinicId
          OR EXISTS (
            SELECT 1 FROM staff_branch_associations sba
            INNER JOIN clinic_branch cb ON cb.id = sba.branch_id
            WHERE sba.staff_id = s.id AND cb.clinic_id = :clinicId
          )
        )`,
        { clinicId },
      );

    if (branchId) {
      qb.andWhere(
        `(
          s.branchId = :branchId
          OR (
            s.branchId IS NULL
            AND NOT EXISTS (
              SELECT 1 FROM staff_branch_associations sba
              WHERE sba.staff_id = s.id
            )
          )
          OR EXISTS (
            SELECT 1 FROM staff_branch_associations sba
            WHERE sba.staff_id = s.id
              AND sba.branch_id = :branchId
          )
        )`,
        { branchId },
      );
    }

    qb.orderBy('s.createdAt', 'DESC')
      .skip((page - 1) * limit)
      .take(limit);

    const [data, total] = await qb.getManyAndCount();
    return { data, total, page, limit };
  }

  async findByUser(userId: string): Promise<ClinicStaffEntity[]> {
    return this.repo.find({
      where: { userId },
      relations: [
        'clinic',
        'branch',
        'branchAssociations',
        'branchAssociations.branch',
      ],
    });
  }

  async getStaffRoleCounts(
    clinicId: string,
    branchId?: string,
  ): Promise<{ role: string; count: string }[]> {
    const qb = this.repo
      .createQueryBuilder('s')
      .select('s.role', 'role')
      .addSelect('COUNT(*)', 'count')
      .where('s.clinicId = :clinicId', { clinicId })
      .andWhere("s.status = 'ACTIVE'");

    if (branchId) {
      qb.andWhere('s.branchId = :branchId', { branchId });
    }

    return qb.groupBy('s.role').getRawMany();
  }

  async getCustomRoleCounts(
    clinicId: string,
    branchId?: string,
  ): Promise<{ customRoleId: string; count: string }[]> {
    const qb = this.repo
      .createQueryBuilder('s')
      .select('s.custom_role_id', 'customRoleId')
      .addSelect('COUNT(*)', 'count')
      .where('s.clinicId = :clinicId', { clinicId })
      .andWhere("s.status = 'ACTIVE'")
      .andWhere('s.custom_role_id IS NOT NULL');

    if (branchId) {
      qb.andWhere('s.branchId = :branchId', { branchId });
    }

    return qb.groupBy('s.custom_role_id').getRawMany();
  }
}
