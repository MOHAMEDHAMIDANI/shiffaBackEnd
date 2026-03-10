import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository, In, EntityManager } from 'typeorm';
import {
  LeaveAppointmentConflictEntity,
  ConflictResolutionStatus,
} from '../entity/leave_appointment_conflict.entity';

export interface CreateConflictInput {
  leaveRequestId: string;
  appointmentId: string;
  appointmentDate: Date;
  appointmentTime?: string;
}

export interface ResolveConflictInput {
  resolutionStatus: ConflictResolutionStatus;
  resolutionNote?: string;
  rescheduledToAppointmentId?: string;
  reassignedToDoctorId?: string;
  resolvedBy: string;
}

@Injectable()
export class LeaveConflictRepository {
  constructor(
    @InjectRepository(LeaveAppointmentConflictEntity)
    private readonly repository: Repository<LeaveAppointmentConflictEntity>,
  ) {}

  /**
   * Create multiple conflicts at once (when detecting conflicts for a leave request)
   */
  async createConflicts(
    inputs: CreateConflictInput[],
    manager?: EntityManager,
  ): Promise<LeaveAppointmentConflictEntity[]> {
    const repo = manager
      ? manager.getRepository(LeaveAppointmentConflictEntity)
      : this.repository;

    const entities = inputs.map((input) =>
      repo.create({
        ...input,
        resolutionStatus: ConflictResolutionStatus.PENDING,
      }),
    );

    return repo.save(entities);
  }

  /**
   * Get all conflicts for a leave request
   */
  async getConflictsForLeave(
    leaveRequestId: string,
  ): Promise<LeaveAppointmentConflictEntity[]> {
    return this.repository.find({
      where: { leaveRequestId },
      relations: [
        'appointment',
        'appointment.user',
        'appointment.slot',
        'appointment.slot.appointmentDay',
      ],
      order: { appointmentDate: 'ASC', appointmentTime: 'ASC' },
    });
  }

  /**
   * Get pending (unresolved) conflicts for a leave request
   */
  async getPendingConflicts(
    leaveRequestId: string,
  ): Promise<LeaveAppointmentConflictEntity[]> {
    return this.repository.find({
      where: {
        leaveRequestId,
        resolutionStatus: ConflictResolutionStatus.PENDING,
      },
      relations: [
        'appointment',
        'appointment.user',
        'appointment.slot',
        'appointment.slot.appointmentDay',
      ],
      order: { appointmentDate: 'ASC' },
    });
  }

  /**
   * Get a single conflict by ID
   */
  async findOne(id: string): Promise<LeaveAppointmentConflictEntity | null> {
    return this.repository.findOne({
      where: { id },
      relations: [
        'appointment',
        'appointment.user',
        'appointment.slot',
        'leaveRequest',
      ],
    });
  }

  /**
   * Resolve a single conflict
   */
  async resolveConflict(
    id: string,
    input: ResolveConflictInput,
  ): Promise<LeaveAppointmentConflictEntity> {
    await this.repository.update(id, {
      ...input,
      resolvedAt: new Date(),
    });

    return this.repository.findOneOrFail({
      where: { id },
      relations: ['appointment', 'appointment.user'],
    });
  }

  /**
   * Bulk resolve conflicts (e.g., cancel all)
   */
  async bulkResolve(ids: string[], input: ResolveConflictInput): Promise<void> {
    if (!ids.length) return;

    await this.repository.update(
      { id: In(ids) },
      {
        ...input,
        resolvedAt: new Date(),
      },
    );
  }

  /**
   * Check if all conflicts are resolved for a leave request
   */
  async areAllConflictsResolved(leaveRequestId: string): Promise<boolean> {
    const pendingCount = await this.repository.count({
      where: {
        leaveRequestId,
        resolutionStatus: ConflictResolutionStatus.PENDING,
      },
    });
    return pendingCount === 0;
  }

  /**
   * Get conflict summary for a leave request
   */
  async getConflictSummary(leaveRequestId: string): Promise<{
    total: number;
    pending: number;
    resolved: number;
    byStatus: Record<ConflictResolutionStatus, number>;
  }> {
    const conflicts = await this.repository.find({
      where: { leaveRequestId },
      select: ['resolutionStatus'],
    });

    const byStatus = {} as Record<ConflictResolutionStatus, number>;
    for (const status of Object.values(ConflictResolutionStatus)) {
      byStatus[status] = 0;
    }

    let pending = 0;
    let resolved = 0;

    for (const conflict of conflicts) {
      byStatus[conflict.resolutionStatus]++;
      if (conflict.resolutionStatus === ConflictResolutionStatus.PENDING) {
        pending++;
      } else {
        resolved++;
      }
    }

    return {
      total: conflicts.length,
      pending,
      resolved,
      byStatus,
    };
  }

  /**
   * Delete all conflicts for a leave request (when leave is cancelled/rejected)
   */
  async deleteConflictsForLeave(leaveRequestId: string): Promise<void> {
    await this.repository.delete({ leaveRequestId });
  }

  /**
   * Auto-resolve conflict when appointment is cancelled externally
   */
  async autoResolveForAppointment(appointmentId: string): Promise<void> {
    await this.repository.update(
      {
        appointmentId,
        resolutionStatus: ConflictResolutionStatus.PENDING,
      },
      {
        resolutionStatus: ConflictResolutionStatus.AUTO_RESOLVED,
        resolutionNote: 'Appointment was cancelled or completed',
        resolvedAt: new Date(),
      },
    );
  }
}
