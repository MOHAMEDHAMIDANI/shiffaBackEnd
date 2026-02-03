import {
  Entity,
  PrimaryGeneratedColumn,
  Column,
  ManyToOne,
  JoinColumn,
  CreateDateColumn,
  UpdateDateColumn,
  Index,
} from 'typeorm';
import { DoctorLeaveRequestEntity } from './doctor_leave.entity';
import { AppointmentEntity } from 'src/appointment/entity/appointment.entity';

/**
 * 🔄 CONFLICT RESOLUTION STATUS
 * Similar to GitHub merge conflicts - must be resolved before proceeding
 */
export enum ConflictResolutionStatus {
  PENDING = 'PENDING', // Conflict detected, awaiting resolution
  CANCELLED = 'CANCELLED', // Appointment was cancelled
  RESCHEDULED = 'RESCHEDULED', // Appointment was rescheduled to another date
  REASSIGNED = 'REASSIGNED', // Appointment was assigned to another doctor
  WAIVED = 'WAIVED', // Conflict waived by owner (patient notified)
  AUTO_RESOLVED = 'AUTO_RESOLVED', // System auto-resolved (e.g., patient cancelled)
}

/**
 * 🔀 LEAVE APPOINTMENT CONFLICT ENTITY
 * Tracks conflicts between leave requests and existing appointments.
 * Like GitHub conflicts, all must be resolved before the leave can be approved.
 */
@Entity('leave_appointment_conflicts')
@Index(['leaveRequestId', 'resolutionStatus'])
@Index(['appointmentId'])
export class LeaveAppointmentConflictEntity {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @ManyToOne(() => DoctorLeaveRequestEntity, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'leave_request_id' })
  leaveRequest: DoctorLeaveRequestEntity;

  @Column({ name: 'leave_request_id' })
  leaveRequestId: string;

  @ManyToOne(() => AppointmentEntity, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'appointment_id' })
  appointment: AppointmentEntity;

  @Column({ name: 'appointment_id' })
  appointmentId: string;

  /**
   * Snapshot of appointment date at time of conflict detection
   * (in case appointment is modified later)
   */
  @Column({ type: 'date' })
  appointmentDate: Date;

  /**
   * Snapshot of appointment time at time of conflict detection
   */
  @Column({ type: 'time', nullable: true })
  appointmentTime: string;

  @Column({
    type: 'enum',
    enum: ConflictResolutionStatus,
    default: ConflictResolutionStatus.PENDING,
  })
  resolutionStatus: ConflictResolutionStatus;

  @Column({ type: 'text', nullable: true })
  resolutionNote: string;

  /**
   * ID of the new appointment if rescheduled
   */
  @Column({ name: 'rescheduled_to_appointment_id', nullable: true })
  rescheduledToAppointmentId: string;

  /**
   * ID of the new doctor if reassigned
   */
  @Column({ name: 'reassigned_to_doctor_id', nullable: true })
  reassignedToDoctorId: string;

  /**
   * User who resolved this conflict
   */
  @Column({ name: 'resolved_by', nullable: true })
  resolvedBy: string;

  @Column({ type: 'timestamptz', nullable: true })
  resolvedAt: Date;

  @CreateDateColumn({ type: 'timestamptz' })
  createdAt: Date;

  @UpdateDateColumn({ type: 'timestamptz' })
  updatedAt: Date;
}
