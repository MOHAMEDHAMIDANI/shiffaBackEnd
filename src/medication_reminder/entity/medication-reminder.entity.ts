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
import { UserEntity } from '../../user/entity/user.entity';

export enum MedicationFrequency {
  ONCE_DAILY = 'ONCE_DAILY',
  TWICE_DAILY = 'TWICE_DAILY',
  THREE_TIMES_DAILY = 'THREE_TIMES_DAILY',
  FOUR_TIMES_DAILY = 'FOUR_TIMES_DAILY',
  AS_NEEDED = 'AS_NEEDED',
  CUSTOM = 'CUSTOM',
}

export enum MedicationSource {
  SELF = 'SELF',
  PRESCRIPTION = 'PRESCRIPTION',
}

@Entity('medication_reminder')
export class MedicationReminderEntity {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Index()
  @Column({ type: 'uuid' })
  userId: string;

  @ManyToOne(() => UserEntity, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'userId' })
  user: UserEntity;

  /** The patient the reminder is for (a family member may have no account). */
  @Column({ name: 'patient_id', type: 'uuid', nullable: true })
  patientId: string | null;

  @Column({ type: 'varchar', length: 250 })
  medicationName: string;

  /** Dosage amount, e.g. "500", "1", "10" */
  @Column({ type: 'varchar', length: 50 })
  dosage: string;

  /** Unit, e.g. "mg", "g", "ml", "comprimé", "gélule", "goutte" */
  @Column({ type: 'varchar', length: 50, default: 'comprimé' })
  unit: string;

  @Column({
    type: 'enum',
    enum: MedicationFrequency,
    default: MedicationFrequency.ONCE_DAILY,
  })
  frequency: MedicationFrequency;

  /** Times of day in HH:mm format, e.g. ["08:00", "20:00"] */
  @Column({ type: 'simple-array' })
  scheduleTimes: string[];

  /** Days of week (1=Mon, 7=Sun). Empty array = every day */
  @Column({ type: 'simple-array', nullable: true })
  daysOfWeek: string[];

  @Column({ type: 'date' })
  startDate: string;

  @Column({ type: 'date', nullable: true })
  endDate: string;

  /** Instructions e.g. "Pendant le repas", "À jeun", "Avant de dormir" */
  @Column({ type: 'varchar', length: 255, nullable: true })
  instructions: string;

  /** Visual accent color: blue, emerald, amber, rose, violet */
  @Column({ type: 'varchar', length: 50, default: 'blue' })
  color: string;

  @Index()
  @Column({ type: 'boolean', default: true })
  isActive: boolean;

  /** Self-entered vs future prescription import */
  @Column({
    type: 'enum',
    enum: MedicationSource,
    default: MedicationSource.SELF,
  })
  source: MedicationSource;

  @Column({ type: 'text', nullable: true })
  notes: string;

  /** Set for reminders created automatically after a pharmacy dispense */
  @Column({ type: 'uuid', nullable: true })
  prescriptionId: string | null;

  @Column({ type: 'uuid', nullable: true })
  prescriptionItemId: string | null;

  /** The posology could not be read with confidence: the patient should check it */
  @Column({ type: 'boolean', default: false })
  needsReview: boolean;

  @CreateDateColumn({ type: 'timestamptz' })
  createdAt: Date;

  @UpdateDateColumn({ type: 'timestamptz' })
  updatedAt: Date;
}
