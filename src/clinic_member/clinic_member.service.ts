import { Injectable } from '@nestjs/common';
import { clinic_member_source } from 'src/common/enum/all.enum';
import { ClinicMemberRepository } from './clinic_member.repository';
import { ClinicMemberEntity } from './entity/clinic_member.entity';

export interface EnsureClinicMemberInput {
  clinicId: string;
  userId: string;
  sourceType: clinic_member_source;
  sourceId?: string;
  sourceBranchId?: string;
}

@Injectable()
export class ClinicMemberService {
  constructor(private readonly repository: ClinicMemberRepository) {}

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
}
