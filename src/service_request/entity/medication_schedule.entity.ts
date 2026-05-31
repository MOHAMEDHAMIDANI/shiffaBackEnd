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
import { PatientEntity } from 'src/patient/entity/patient.entity';

@Entity('medication_schedule')
@Index(['patientId', 'isActive'])
@Index(['clinicId', 'nextDoseAt'])
export class MedicationScheduleEntity {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @ManyToOne(() => PatientEntity, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'patient_id' })
  patient: PatientEntity;

  @Index()
  @Column({ name: 'patient_id', type: 'uuid' })
  patientId: string;

  @Column({ name: 'clinic_id', type: 'uuid' })
  clinicId: string;

  /** Linked prescription item for traceability */
  @Column({ name: 'prescription_id', type: 'uuid', nullable: true })
  prescriptionId: string | null;

  @Column({ name: 'prescription_item_id', type: 'uuid', nullable: true })
  prescriptionItemId: string | null;

  /** Linked bed assignment for inpatient context */
  @Column({ name: 'bed_assignment_id', type: 'uuid', nullable: true })
  bedAssignmentId: string | null;

  @Column({ type: 'varchar', length: 255 })
  medicationName: string;

  @Column({ type: 'varchar', length: 100, nullable: true })
  dosage: string;

  @Column({ type: 'varchar', length: 100, nullable: true })
  route: string;

  /** Interval in minutes between doses (e.g., 240 = every 4 hours) */
  @Column({ type: 'int' })
  intervalMinutes: number;

  /** When the next dose is due */
  @Column({ type: 'timestamptz', name: 'next_dose_at', nullable: true })
  nextDoseAt: Date | null;

  @Column({ type: 'timestamptz', name: 'start_date' })
  startDate: Date;

  @Column({ type: 'timestamptz', name: 'end_date', nullable: true })
  endDate: Date | null;

  /** Total doses to administer (null = indefinite until end_date) */
  @Column({ type: 'int', name: 'total_doses', nullable: true })
  totalDoses: number | null;

  @Column({ type: 'int', name: 'doses_given', default: 0 })
  dosesGiven: number;

  @Column({ type: 'boolean', name: 'is_active', default: true })
  isActive: boolean;

  @Column({ type: 'text', nullable: true })
  notes: string;

  /** Who ordered this schedule (doctor userId) */
  @Column({ type: 'uuid', name: 'ordered_by_id' })
  orderedById: string;

  @CreateDateColumn({ type: 'timestamptz' })
  createdAt: Date;

  @UpdateDateColumn({ type: 'timestamptz' })
  updatedAt: Date;
}
