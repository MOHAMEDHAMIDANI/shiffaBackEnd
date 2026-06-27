import {
  service_request_type,
  service_request_priority,
  service_request_status,
} from 'src/common/enum/all.enum';
import {
  Entity,
  PrimaryGeneratedColumn,
  Column,
  CreateDateColumn,
  UpdateDateColumn,
  Index,
  ManyToOne,
  OneToMany,
  JoinColumn,
} from 'typeorm';
import { UserEntity } from 'src/user/entity/user.entity';
import { PatientEntity } from 'src/patient/entity/patient.entity';
import { ServiceRequestOccurrenceEntity } from './service_request_occurrence.entity';
import { BedAssignmentEntity } from 'src/hospital/entity/bed_assignment.entity';
import { BedEntity } from 'src/hospital/entity/bed.entity';

@Entity('service_request')
@Index(['patientId', 'status'])
@Index(['assigneeId', 'status'])
@Index(['clinicId', 'status', 'scheduledTime'])
export class ServiceRequestEntity {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  /** The person creating the request (doctor, head nurse, etc.) */
  @ManyToOne(() => UserEntity, { nullable: true })
  @JoinColumn({ name: 'requester_id' })
  requester: UserEntity;

  @Column({ name: 'requester_id', type: 'uuid' })
  requesterId: string;

  /** The staff member assigned to execute the task */
  @ManyToOne(() => UserEntity, { nullable: true })
  @JoinColumn({ name: 'assignee_id' })
  assignee: UserEntity;

  @Index()
  @Column({ name: 'assignee_id', type: 'uuid', nullable: true })
  assigneeId: string | null;

  @ManyToOne(() => PatientEntity, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'patient_id' })
  patient: PatientEntity;

  @Index()
  @Column({ name: 'patient_id', type: 'uuid' })
  patientId: string;

  @Index()
  @Column({ name: 'clinic_id', type: 'uuid' })
  clinicId: string;

  @Index()
  @Column({ name: 'branch_id', type: 'uuid', nullable: true })
  branchId: string | null;

  @Column({ name: 'bed_assignment_id', type: 'uuid', nullable: true })
  bedAssignmentId: string | null;

  @ManyToOne(() => BedAssignmentEntity, { nullable: true })
  @JoinColumn({ name: 'bed_assignment_id' })
  bedAssignment: BedAssignmentEntity;

  /** Explicit link to the bed */
  @Index()
  @Column({ name: 'bed_id', type: 'uuid', nullable: true })
  bedId: string | null;

  @ManyToOne(() => BedEntity, { nullable: true })
  @JoinColumn({ name: 'bed_id' })
  bed: BedEntity;

  /** @deprecated Use systemRoles + customRoleIds instead */
  @Column('simple-array', { name: 'notified_roles', nullable: true })
  notifiedRoles: string[];

  @Column('simple-array', { name: 'system_roles', nullable: true })
  systemRoles: string[];

  @Column('simple-array', { name: 'custom_role_ids', nullable: true })
  customRoleIds: string[];

  @Column({ type: 'boolean', name: 'is_interrupted', default: false })
  isInterrupted: boolean;

  @Column({ type: 'enum', enum: service_request_type })
  type: service_request_type;

  @Column({
    type: 'enum',
    enum: service_request_priority,
    default: service_request_priority.MEDIUM,
  })
  priority: service_request_priority;

  @Index()
  @Column({
    type: 'enum',
    enum: service_request_status,
    default: service_request_status.PENDING,
  })
  status: service_request_status;

  @Column({ type: 'varchar', length: 300, nullable: true })
  title: string;

  @Column({ type: 'text', nullable: true })
  description: string;

  /**
   * @deprecated Use ServiceRequestOccurrenceEntity instead.
   * Kept for backward compat reads of old data.
   */
  @Column({ type: 'jsonb', nullable: true, default: [] })
  checklist: any[];

  @Column({ type: 'jsonb', nullable: true, name: 'protocol_data' })
  protocolData: any;

  // ─── Protocol Fields ─────────────────────────────────────

  @Column({ type: 'boolean', name: 'is_recurring', default: false })
  isRecurring: boolean;

  @Column({ type: 'double precision', name: 'interval_hours', nullable: true })
  intervalHours: number | null;

  @Column({ type: 'int', name: 'total_occurrences', nullable: true })
  totalOccurrences: number | null;

  /** Alert sent X minutes before each occurrence */
  @Column({
    type: 'int',
    name: 'reminder_minutes_before',
    default: 15,
    nullable: true,
  })
  reminderMinutesBefore: number;

  @OneToMany(
    () => ServiceRequestOccurrenceEntity,
    (occ) => occ.serviceRequest,
    { cascade: true },
  )
  occurrences: ServiceRequestOccurrenceEntity[];

  // ─── Scheduling ──────────────────────────────────────────

  /** When the task should be performed */
  @Column({ type: 'timestamptz', name: 'scheduled_time', nullable: true })
  scheduledTime: Date | null;

  /** Alert sent X minutes before scheduledTime (legacy) */
  @Column({ type: 'boolean', name: 'alert_sent', default: false })
  alertSent: boolean;

  /** When the task was actually completed */
  @Column({ type: 'timestamptz', name: 'completed_at', nullable: true })
  completedAt: Date | null;

  @Column({ type: 'uuid', name: 'completed_by_id', nullable: true })
  completedById: string | null;

  /** Escalation fields */
  @Column({ type: 'boolean', name: 'is_escalated', default: false })
  isEscalated: boolean;

  @Column({ type: 'uuid', name: 'escalated_to_id', nullable: true })
  escalatedToId: string | null;

  @Column({ type: 'timestamptz', name: 'escalated_at', nullable: true })
  escalatedAt: Date | null;

  @CreateDateColumn({ type: 'timestamptz' })
  createdAt: Date;

  @UpdateDateColumn({ type: 'timestamptz' })
  updatedAt: Date;
}
