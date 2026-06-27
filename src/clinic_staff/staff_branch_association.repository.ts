import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { StaffBranchAssociationEntity } from './entity/staff_branch_association.entity';

@Injectable()
export class StaffBranchAssociationRepository {
  constructor(
    @InjectRepository(StaffBranchAssociationEntity)
    private readonly repository: Repository<StaffBranchAssociationEntity>,
  ) {}

  async findByStaffId(
    staffId: string,
  ): Promise<StaffBranchAssociationEntity[]> {
    return this.repository.find({
      where: { staffId },
      relations: ['branch'],
    });
  }

  async findByBranchId(
    branchId: string,
  ): Promise<StaffBranchAssociationEntity[]> {
    return this.repository.find({
      where: { branchId },
      relations: ['staff'],
    });
  }

  async replaceStaffAssociations(
    staffId: string,
    branchIds: string[],
  ): Promise<void> {
    await this.repository.manager.transaction(async (manager) => {
      await manager.delete(StaffBranchAssociationEntity, { staffId });
      if (!branchIds.length) return;
      const unique = [...new Set(branchIds)];
      const rows = unique.map((branchId) =>
        manager.create(StaffBranchAssociationEntity, {
          staffId,
          branchId,
        }),
      );
      await manager.save(rows);
    });
  }
}
