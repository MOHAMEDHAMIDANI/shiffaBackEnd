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
  async getClinicDoctors(clinicId: string, branchId?: string): Promise<any[]> {
    // 1. Get all branch IDs for this clinic (or just the requested one if it belongs to the clinic)
    const branches = await this.dataSource
      .getRepository(ClinicBranchEntity)
      .find({ 
        where: { 
          clinicId, 
          isActive: true,
          ...(branchId ? { id: branchId } : {})
        }, 
        select: ['id'] 
      });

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
        
        // The frontend expects the full DoctorEntity (doc.id, doc.user.firstName, doc.associations)
        const doctorObj = assoc.doctor as any;
        
        // Attach associations without the circular 'doctor' reference
        doctorObj.associations = associations
          .filter(a => a.doctorId === assoc.doctorId)
          .map(a => {
            const { doctor, ...rest } = a;
            return rest;
          });
        
        doctors.push(doctorObj);
      }
    }

    return doctors;
  }
}
