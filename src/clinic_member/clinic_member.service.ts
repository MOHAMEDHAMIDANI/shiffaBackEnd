import { Injectable } from '@nestjs/common';
import { DataSource } from 'typeorm';
import { clinic_member_source } from 'src/common/enum/all.enum';
import { ClinicMemberRepository } from './clinic_member.repository';
import { ClinicMemberEntity } from './entity/clinic_member.entity';
import { ClinicBranchEntity } from 'src/clinic_branch/entity/clinic_branch.entity';
import { DoctorBranchAssociationEntity } from 'src/doctor-branch-association/doctor_branch_associations.entity';

export interface EnsureClinicMemberInput {
  clinicId: string;
  userId: string;
  sourceType: clinic_member_source;
  sourceId?: string;
  sourceBranchId?: string;
}

@Injectable()
export class ClinicMemberService {
  constructor(
    private readonly repository: ClinicMemberRepository,
    private readonly dataSource: DataSource,
  ) {}

  async ensureMember(
    input: EnsureClinicMemberInput,
  ): Promise<ClinicMemberEntity | null> {
    if (!input?.clinicId || !input?.userId) {
      return null;
    }

    const existing = await this.repository.findByClinicAndUser(
      input.clinicId,
      input.userId,
    );
    if (existing) {
      return existing;
    }

    return this.repository.createMember(input);
  }

  async getClinicMembers(
    clinicId: string,
    page?: number,
    limit?: number,
  ): Promise<{ data: ClinicMemberEntity[]; total: number }> {
    return this.repository.findByClinicIdPaginated(
      clinicId,
      page ?? 1,
      limit ?? 20,
    );
  }

  async getUserClinics(
    userId: string,
    page?: number,
    limit?: number,
  ): Promise<{ data: ClinicMemberEntity[]; total: number }> {
    return this.repository.findByUserIdPaginated(
      userId,
      page ?? 1,
      limit ?? 20,
    );
  }

  /**
   * Get doctors associated with a clinic via its branches.
   * Queries clinic_branch → doctor_branch_associations → doctor + doctor.user
   * Returns unique doctors (de-duped by doctorId).
   */
  async getClinicDoctors(clinicId: string): Promise<any[]> {
    // 1. Get all branch IDs for this clinic
    const branches = await this.dataSource
      .getRepository(ClinicBranchEntity)
      .find({ where: { clinicId, isActive: true }, select: ['id'] });

    if (!branches.length) return [];

    const branchIds = branches.map((b) => b.id);

    // 2. Get active doctor-branch associations for those branches
    const associations = await this.dataSource
      .getRepository(DoctorBranchAssociationEntity)
      .createQueryBuilder('dba')
      .leftJoinAndSelect('dba.doctor', 'doctor')
      .leftJoinAndSelect('doctor.user', 'user')
      .where('dba.branchId IN (:...branchIds)', { branchIds })
      .andWhere('dba.isActive = :active', { active: true })
      .getMany();

    // 3. De-duplicate by doctorId
    const seen = new Set<string>();
    const doctors: any[] = [];
    for (const assoc of associations) {
      if (assoc.doctor && !seen.has(assoc.doctorId)) {
        seen.add(assoc.doctorId);
        doctors.push({
          doctorId: assoc.doctorId,
          userId: assoc.doctor.userId,
          specialization: assoc.doctor.specialization,
          firstName: assoc.doctor.user?.firstName ?? '',
          lastName: assoc.doctor.user?.lastName ?? '',
          profileImageUrl: assoc.doctor.profileImageUrl,
        });
      }
    }

    return doctors;
  }
}
