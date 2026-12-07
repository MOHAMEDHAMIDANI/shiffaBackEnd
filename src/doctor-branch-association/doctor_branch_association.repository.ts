import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { DoctorBranchAssociationEntity } from './doctor_branch_associations.entity';
import { EventEmitter2 } from '@nestjs/event-emitter';
import { LEAVE_MEMBER_JOINED } from 'src/leave/leave-balance.service';

@Injectable()
export class DoctorBranchAssociationRepository {
  constructor(
    @InjectRepository(DoctorBranchAssociationEntity)
    private readonly repository: Repository<DoctorBranchAssociationEntity>,
    private readonly events: EventEmitter2,
  ) {}

  /**
   * A doctor joined a branch (new or reactivated link): the leave engine gives
   * the days earned under the facility's policy (the nightly run catches up if
   * this fails).
   */
  private joined(associationId: string) {
    this.events.emit(LEAVE_MEMBER_JOINED, { kind: 'doctor', associationId });
  }

  /** The link for this doctor and branch, active or not. */
  async findAnyByDoctorAndBranch(doctorId: string, branchId: string): Promise<DoctorBranchAssociationEntity | null> {
    return this.repository.findOne({ where: { doctorId, branchId } });
  }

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
      this.joined(row.id);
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
  ): Promise<void> {
    const joinedIds: string[] = [];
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
            // Preserve existing association and keep its accrued leave days
            if (current.isActive === false) joinedIds.push(current.id);
            current.isActive = true;
            current.associationType = isPrimary ? 'PRIMARY' : 'PART_TIME';
            await transactionalEntityManager.save(
              DoctorBranchAssociationEntity,
              current,
            );
          } else {
            // Brand new association: its leave days come from the facility's policy (after commit)
            const newAssoc = transactionalEntityManager.create(
              DoctorBranchAssociationEntity,
              {
                doctorId,
                branchId: bId,
                isActive: true,
                associationType: isPrimary ? 'PRIMARY' : 'PART_TIME',
                employmentType: 'CONTRACTOR',
              },
            );
            const savedAssoc = await transactionalEntityManager.save(
              DoctorBranchAssociationEntity,
              newAssoc,
            );
            joinedIds.push(savedAssoc.id);
          }
        }
      },
    );
    joinedIds.forEach((id) => this.joined(id));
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
    } as any);
    const saved = (await this.repository.save(entity)) as unknown as DoctorBranchAssociationEntity;
    if (saved.isActive !== false) this.joined(saved.id);
    return saved;
  }

  async countActiveDoctorsByBranch(branchId: string): Promise<number> {
    return this.repository.count({
      where: { branchId, isActive: true },
    });
  }
}
