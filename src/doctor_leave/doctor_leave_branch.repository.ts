import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { In, Repository } from 'typeorm';
import { DoctorLeaveBranchEntity } from './entity/doctor_leave_branch.entity';

@Injectable()
export class DoctorLeaveBranchRepository {
  constructor(
    @InjectRepository(DoctorLeaveBranchEntity)
    private readonly repository: Repository<DoctorLeaveBranchEntity>,
  ) {}

  async replaceLeaveBranches(
    leaveId: string,
    branchIds: string[],
  ): Promise<void> {
    await this.repository.delete({ leaveId });

    if (!branchIds.length) return;

    const rows = branchIds.map((branchId) =>
      this.repository.create({
        leaveId,
        clinicBranchId: branchId,
      }),
    );

    await this.repository.save(rows);
  }

  async getBranchIdsForLeaves(leaveIds: string[]): Promise<string[]> {
    if (!leaveIds.length) return [];

    const records = await this.repository.find({
      where: { leaveId: In(leaveIds) },
      select: ['clinicBranchId'],
    });

    return records.map((record) => record.clinicBranchId);
  }
}
