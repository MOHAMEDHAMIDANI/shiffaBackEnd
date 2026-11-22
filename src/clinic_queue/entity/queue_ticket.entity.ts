import { DoctorEntity } from 'src/doctor/entity/doctor.entity';
import { AppointmentEntity } from 'src/appointment/entity/appointment.entity';
import {
  queue_entry_type,
  queue_ticket_status,
} from 'src/common/enum/all.enum';
import { getEncryptionTransformer } from 'src/encryption/encryption-transformer.factory';
import { PatientEntity } from 'src/patient/entity/patient.entity';
import { UserEntity } from 'src/user/entity/user.entity';
import {
  Column,
  CreateDateColumn,
  Entity,
  Index,
  JoinColumn,
  ManyToOne,
  PrimaryGeneratedColumn,
  UpdateDateColumn,
} from 'typeorm';
import { QueuePriorityCategoryEntity } from './queue_priority_category.entity';
import { QueueSessionEntity } from './queue_session.entity';

@Entity('queue_ticket')
@Index(['queueSessionId', 'status'])
@Index(['queueSessionId', 'priorityScore', 'joinedAt'])
@Index('uq_active_ticket_per_user_session', ['userId', 'queueSessionId'], {
  unique: true,
  where:
    '"user_id" IS NOT NULL AND "status" NOT IN (\'CANCELLED\', \'NO_SHOW\')',
})
@Index(
  'uq_active_ticket_per_patient_session',
  ['patientId', 'queueSessionId'],
  {
    unique: true,
    where:
      '"patient_id" IS NOT NULL AND "status" NOT IN (\'CANCELLED\', \'NO_SHOW\')',
  },
)
export class QueueTicketEntity {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @ManyToOne(() => QueueSessionEntity, (session) => session.tickets, {
    onDelete: 'CASCADE',
  })
  @JoinColumn({ name: 'queue_session_id' })
  queueSession: QueueSessionEntity;

  @Column({ name: 'queue_session_id' })
  queueSessionId: string;

  @ManyToOne(() => PatientEntity, { nullable: true })
  @JoinColumn({ name: 'patient_id' })
  patient: PatientEntity;

  @Column({ name: 'patient_id', nullable: true })
  patientId: string;

  @ManyToOne(() => UserEntity, { nullable: true })
  @JoinColumn({ name: 'user_id' })
  user: UserEntity;

  @Column({ name: 'user_id', nullable: true })
  userId: string;

  @ManyToOne(() => AppointmentEntity, { nullable: true })
  @JoinColumn({ name: 'appointment_id' })
  appointment: AppointmentEntity;

  @Column({ name: 'appointment_id', nullable: true })
  appointmentId: string;

  @Column({ type: 'int' })
  ticketNumber: number;

  @Column({ type: 'varchar', length: 100 })
  ticketDisplay: string;

  @ManyToOne(() => QueuePriorityCategoryEntity, { nullable: true })
  @JoinColumn({ name: 'priority_category_id' })
  priorityCategory: QueuePriorityCategoryEntity;

  @Column({ name: 'priority_category_id', nullable: true })
  priorityCategoryId: string;

  @Column({ type: 'int', default: 3 })
  priorityScore: number;

  @Column({
    type: 'enum',
    enum: queue_ticket_status,
    default: queue_ticket_status.WAITING,
  })
  status: queue_ticket_status;

  @Column({
    type: 'enum',
    enum: queue_entry_type,
    default: queue_entry_type.WALK_IN,
  })
  entryType: queue_entry_type;

  @Column({
    type: 'text',
    nullable: true,
    transformer: getEncryptionTransformer(),
  })
  patientName: string;

  @Column({
    type: 'text',
    nullable: true,
    transformer: getEncryptionTransformer(),
  })
  patientPhone: string;

  @Column({ type: 'date', nullable: true })
  patientBirthDate: Date;

  @Column({ type: 'timestamptz' })
  joinedAt: Date;

  @Column({ type: 'timestamptz', nullable: true })
  calledAt: Date;

  @Column({ type: 'timestamptz', nullable: true })
  serviceStartAt: Date;

  @Column({ type: 'timestamptz', nullable: true })
  serviceEndAt: Date;

  @Column({ type: 'timestamptz', nullable: true })
  holdAt: Date;

  @Column({
    type: 'text',
    nullable: true,
    transformer: getEncryptionTransformer(),
  })
  holdReason: string;

  @Column({ type: 'int', nullable: true })
  estimatedWaitMinutes: number;

  @Column({
    type: 'text',
    nullable: true,
    transformer: getEncryptionTransformer(),
  })
  notes: string;

  @ManyToOne(() => UserEntity, { nullable: true })
  @JoinColumn({ name: 'called_by' })
  calledByUser: UserEntity;

  /** Shared (branch) queue: the doctor who took this ticket. */
  @ManyToOne(() => DoctorEntity, { nullable: true, onDelete: 'SET NULL' })
  @JoinColumn({ name: 'assigned_doctor_id' })
  assignedDoctor: DoctorEntity | null;

  @Column({ name: 'assigned_doctor_id', type: 'uuid', nullable: true })
  assignedDoctorId: string | null;

  @Column({ name: 'called_by', nullable: true })
  calledBy: string;

  @Column({ type: 'boolean', default: false })
  isOnlineJoin: boolean;

  @Column({ type: 'boolean', default: true })
  hasArrived: boolean;

  @Column({ type: 'boolean', default: false })
  approachingSmsSent: boolean;

  @Column({ type: 'int', nullable: true })
  counterNumber: number;

  @Column({ type: 'int', default: 0 })
  positionInQueue: number;

  @CreateDateColumn({ type: 'timestamptz' })
  createdAt: Date;

  @UpdateDateColumn({ type: 'timestamptz' })
  updatedAt: Date;

  /** Imaging exam this ticket belongs to (radiology department queue). */
  @Column({ type: 'uuid', name: 'ancillary_order_id', nullable: true })
  ancillaryOrderId: string | null;
}
