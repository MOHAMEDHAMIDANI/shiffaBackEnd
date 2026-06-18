import {
  Entity,
  PrimaryGeneratedColumn,
  Column,
  CreateDateColumn,
  Index,
  ManyToOne,
  JoinColumn,
} from 'typeorm';
import { PatientEntity } from 'src/patient/entity/patient.entity';

@Entity('dose_history')
@Index(['patientId', 'administeredAt'])
@Index(['scheduleId'])
export class DoseHistoryEntity {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @ManyToOne(() => PatientEntity, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'patient_id' })
  patient: PatientEntity;

  @Index()
  @Column({ name: 'patient_id', type: 'uuid' })
  patientId: string;

  @Column({ name: 'schedule_id', type: 'uuid' })
  scheduleId: string;

  @Column({ name: 'service_request_id', type: 'uuid', nullable: true })
  serviceRequestId: string | null;

  @Column({ type: 'varchar', length: 255 })
  medicationName: string;

  @Column({ type: 'varchar', length: 100, nullable: true })
  dosage: string;

  @Column({ type: 'varchar', length: 100, nullable: true })
  route: string;

  /** Who administered the dose (nurse/staff userId) */
  @Column({ type: 'uuid', name: 'administered_by_id' })
  administeredById: string;

  @Column({ type: 'timestamptz', name: 'administered_at' })
  administeredAt: Date;

  /** Was it given on time relative to the scheduled time? */
  @Column({ type: 'timestamptz', name: 'scheduled_at', nullable: true })
  scheduledAt: Date | null;

  @Column({ type: 'text', nullable: true })
  notes: string;

  /** e.g., Patient refused, vomited, etc. */
  @Column({ type: 'boolean', default: false })
  wasSkipped: boolean;

  @Column({ type: 'varchar', length: 200, nullable: true })
  skipReason: string;

  @CreateDateColumn({ type: 'timestamptz' })
  createdAt: Date;
}
