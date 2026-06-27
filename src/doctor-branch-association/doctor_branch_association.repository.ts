import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { DoctorBranchAssociationEntity } from './doctor_branch_associations.entity';

@Injectable()
export class DoctorBranchAssociationRepository {
  constructor(
    @InjectRepository(DoctorBranchAssociationEntity)
    private readonly repository: Repository<DoctorBranchAssociationEntity>,
  ) {}

  async findByDoctorId(
    doctorId: string,
  ): Promise<DoctorBranchAssociationEntity[]> {
    return this.repository.find({
      where: { doctorId, isActive: true },
      relations: ['branch', 'branch.clinic'],
    });
  }

  async findByBranchId(
    branchId: string,
  ): Promise<DoctorBranchAssociationEntity[]> {
    return this.repository.find({
      where: { branchId, isActive: true },
      relations: ['doctor', 'doctor.user'],
    });
  }

  async findByDoctorAndBranch(
    doctorId: string,
    branchId: string,
  ): Promise<DoctorBranchAssociationEntity | null> {
    return this.repository.findOne({
      where: { doctorId, branchId, isActive: true },
      relations: ['branch', 'branch.clinic', 'doctor'],
    });
  }

  async createAssociation(
    data: Partial<DoctorBranchAssociationEntity>,
  ): Promise<DoctorBranchAssociationEntity> {
    const entity = this.repository.create(data);
    return this.repository.save(entity);
  }

  async updateAssociation(
    doctorId: string,
    branchId: string,
    updates: Partial<DoctorBranchAssociationEntity>,
  ): Promise<DoctorBranchAssociationEntity | null> {
    if (
      updates.workingHours !== undefined ||
      updates.appointmentDuration !== undefined
    ) {
      updates.scheduleNeedsReset = true;
    }
    await this.repository.update({ doctorId, branchId }, updates);
    return this.findByDoctorAndBranch(doctorId, branchId);
  }

  async deactivateAssociation(
    doctorId: string,
    branchId: string,
  ): Promise<void> {
    await this.repository.update({ doctorId, branchId }, { isActive: false });
  }
  async replaceDoctorAssociations(
    doctorId: string,
    branchIds: string[],
  ): Promise<void> {
    // Start a transaction to ensure data consistency
    await this.repository.manager.transaction(
      async (transactionalEntityManager) => {
        // Remove existing associations
        await transactionalEntityManager.delete(DoctorBranchAssociationEntity, {
          doctorId,
        });

        // Create new associations
        const associations = branchIds.map((branchId) =>
          this.repository.create({
            doctorId,
            branchId,
            isActive: true,
            associationType:
              branchId === branchIds[0] ? 'PRIMARY' : 'PART_TIME', // First branch as primary
            employmentType: 'CONTRACTOR',
          }),
        );

        await transactionalEntityManager.save(
          DoctorBranchAssociationEntity,
          associations,
        );
      },
    );
  }

  async create(data: {
    doctorId: string;
    branchId: string;
    consultationFee?: number;
    associationType?: string;
    isActive?: boolean;
  }): Promise<DoctorBranchAssociationEntity> {
    const entity = this.repository.create({
      doctorId: data.doctorId,
      branchId: data.branchId,
      consultationFee: data.consultationFee,
      associationType: data.associationType || 'PART_TIME',
      employmentType: 'CONTRACTOR',
      isActive: data.isActive ?? true,
    });
    return this.repository.save(entity);
  }

  async countActiveDoctorsByBranch(branchId: string): Promise<number> {
    return this.repository.count({
      where: { branchId, isActive: true },
    });
  }
}
