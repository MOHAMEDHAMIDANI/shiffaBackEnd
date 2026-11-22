import {
  Entity,
  PrimaryGeneratedColumn,
  Column,
  CreateDateColumn,
  UpdateDateColumn,
  Index,
  ManyToOne,
  JoinColumn,
} from 'typeorm';
import { MedicationReminderEntity } from './medication-reminder.entity';

export enum DoseStatus {
  PENDING = 'PENDING',
  TAKEN = 'TAKEN',
  SKIPPED = 'SKIPPED',
  MISSED = 'MISSED',
}

@Entity('medication_log')
@Index(['userId', 'scheduledFor'])
@Index('UQ_medication_log_reminder_scheduled', ['reminderId', 'scheduledFor'], { unique: true })
export class MedicationLogEntity {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Index()
  @Column({ type: 'uuid' })
  reminderId: string;

  @ManyToOne(() => MedicationReminderEntity, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'reminderId' })
  reminder: MedicationReminderEntity;

  @Index()
  @Column({ type: 'uuid' })
  userId: string;

  /** Scheduled dose date & time */
  @Column({ type: 'timestamptz' })
  scheduledFor: Date;

  @Column({
    type: 'enum',
    enum: DoseStatus,
    default: DoseStatus.PENDING,
  })
  status: DoseStatus;

  /** Exact time patient confirmed taking the dose */
  @Column({ type: 'timestamptz', nullable: true })
  takenAt: Date;

  @Column({ type: 'varchar', length: 255, nullable: true })
  notes: string;

  /** When the dose reminder notification was sent (guards against duplicates) */
  @Column({ type: 'timestamptz', nullable: true })
  notifiedAt: Date | null;

  @CreateDateColumn({ type: 'timestamptz' })
  createdAt: Date;

  @UpdateDateColumn({ type: 'timestamptz' })
  updatedAt: Date;
}
