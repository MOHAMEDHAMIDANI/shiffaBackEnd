import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { clinic_member_source } from 'src/common/enum/all.enum';
import { ClinicMemberEntity } from './entity/clinic_member.entity';

export interface CreateClinicMemberInput {
  clinicId: string;
  userId: string;
  sourceType: clinic_member_source;
  sourceId?: string;
  sourceBranchId?: string;
}

@Injectable()
export class ClinicMemberRepository {
  constructor(
    @InjectRepository(ClinicMemberEntity)
    private readonly repository: Repository<ClinicMemberEntity>,
  ) {}

  findByClinicAndUser(clinicId: string, userId: string) {
    return this.repository.findOne({ where: { clinicId, userId } });
  }

  async createMember(
    input: CreateClinicMemberInput,
  ): Promise<ClinicMemberEntity> {
    const entity = this.repository.create({
      clinicId: input.clinicId,
      userId: input.userId,
      sourceType: input.sourceType,
      sourceId: input.sourceId,
      sourceBranchId: input.sourceBranchId,
    });
    return this.repository.save(entity);
  }

  async findByClinicIdPaginated(
    clinicId: string,
    page: number = 1,
    limit: number = 20,
  ): Promise<{ data: ClinicMemberEntity[]; total: number }> {
    const [data, total] = await this.repository.findAndCount({
      where: { clinicId },
      relations: ['user', 'clinic'],
      order: { createdAt: 'DESC' },
      skip: (page - 1) * limit,
      take: limit,
    });

    return { data, total };
  }

  async findByUserIdPaginated(
    userId: string,
    page: number = 1,
    limit: number = 20,
  ): Promise<{ data: ClinicMemberEntity[]; total: number }> {
    const [data, total] = await this.repository.findAndCount({
      where: { userId },
      relations: ['user', 'clinic'],
      order: { createdAt: 'DESC' },
      skip: (page - 1) * limit,
      take: limit,
    });

    return { data, total };
  }
}
