import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { DoctorBranchAssociationEntity } from './doctor_branch_associations.entity';
import {
  LeaveCreditTransactionEntity,
  LeaveCreditTransactionType,
} from 'src/doctor_leave/entity/leave_credit_transaction.entity';
import { DEFAULT_ANNUAL_LEAVE_DAYS } from 'src/common/constants/leave.constants';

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

  /**
   * Link a doctor to one more branch without touching his other links: reactivates an old
   * (inactive) row for that branch, else creates one. Returns true when something changed.
   */
  async ensureActiveLink(doctorId: string, branchId: string): Promise<boolean> {
    const row = await this.repository.findOne({ where: { doctorId, branchId } });
    if (row) {
      if (row.isActive) return false;
      row.isActive = true;
      await this.repository.save(row);
      return true;
    }
    await this.create({ doctorId, branchId, associationType: 'PART_TIME' });
    return true;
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
    defaultCredits = DEFAULT_ANNUAL_LEAVE_DAYS,
  ): Promise<void> {
    await this.repository.manager.transaction(
      async (transactionalEntityManager) => {
        const existing = await transactionalEntityManager.find(
          DoctorBranchAssociationEntity,
          { where: { doctorId } },
        );

        const existingMap = new Map(existing.map((a) => [a.branchId, a]));

        // Remove associations for branches no longer selected
        const toDelete = existing.filter((a) => !branchIds.includes(a.branchId));
        if (toDelete.length > 0) {
          await transactionalEntityManager.delete(
            DoctorBranchAssociationEntity,
            toDelete.map((a) => a.id),
          );
        }

        // Update existing / Insert new associations
        for (let i = 0; i < branchIds.length; i++) {
          const bId = branchIds[i];
          const isPrimary = i === 0;
          const current = existingMap.get(bId);

          if (current) {
            // Preserve existing association and keep its accrued leaveCredits
            current.isActive = true;
            current.associationType = isPrimary ? 'PRIMARY' : 'PART_TIME';
            await transactionalEntityManager.save(
              DoctorBranchAssociationEntity,
              current,
            );
          } else {
            // Brand new association: allocate default annual credits (ERP Onboarding)
            const newAssoc = transactionalEntityManager.create(
              DoctorBranchAssociationEntity,
              {
                doctorId,
                branchId: bId,
                isActive: true,
                associationType: isPrimary ? 'PRIMARY' : 'PART_TIME',
                employmentType: 'CONTRACTOR',
                leaveCredits: defaultCredits,
              },
            );
            const savedAssoc = await transactionalEntityManager.save(
              DoctorBranchAssociationEntity,
              newAssoc,
            );

            if (defaultCredits > 0) {
              const txn = transactionalEntityManager.create(
                LeaveCreditTransactionEntity,
                {
                  doctorId,
                  branchAssociationId: savedAssoc.id,
                  change: defaultCredits,
                  balanceAfter: defaultCredits,
                  transactionType: LeaveCreditTransactionType.ACCRUAL,
                  reason: 'Allocation initiale de congés (ERP Onboarding)',
                },
              );
              await transactionalEntityManager.save(
                LeaveCreditTransactionEntity,
                txn,
              );
            }
          }
        }
      },
    );
  }

  async create(data: {
    doctorId: string;
    branchId: string;
    consultationFee?: number;
    associationType?: string;
    isActive?: boolean;
    leaveCredits?: number;
  }): Promise<DoctorBranchAssociationEntity> {
    const credits = data.leaveCredits ?? DEFAULT_ANNUAL_LEAVE_DAYS;
    const entity = this.repository.create({
      doctorId: data.doctorId,
      branchId: data.branchId,
      consultationFee: data.consultationFee,
      associationType: data.associationType || 'PART_TIME',
      employmentType: 'CONTRACTOR',
      isActive: data.isActive ?? true,
      leaveCredits: credits,
    });
    const saved = await this.repository.save(entity);

    if (credits > 0) {
      const txn = this.repository.manager.create(LeaveCreditTransactionEntity, {
        doctorId: data.doctorId,
        branchAssociationId: saved.id,
        change: credits,
        balanceAfter: credits,
        transactionType: LeaveCreditTransactionType.ACCRUAL,
        reason: 'Allocation initiale de congés (ERP Onboarding)',
      });
      await this.repository.manager.save(LeaveCreditTransactionEntity, txn);
    }

    return saved;
  }

  async countActiveDoctorsByBranch(branchId: string): Promise<number> {
    return this.repository.count({
      where: { branchId, isActive: true },
    });
  }
}
