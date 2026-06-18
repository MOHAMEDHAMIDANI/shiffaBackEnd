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

@Entity('vitals_log')
@Index(['patientId', 'loggedAt'])
export class VitalsLogEntity {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @ManyToOne(() => PatientEntity, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'patient_id' })
  patient: PatientEntity;

  @Index()
  @Column({ name: 'patient_id', type: 'uuid' })
  patientId: string;

  @Column({ name: 'clinic_id', type: 'uuid', nullable: true })
  clinicId: string | null;

  /** Temperature in Celsius */
  @Column({ type: 'decimal', precision: 4, scale: 1, nullable: true })
  temperature: number;

  /** Blood Pressure: systolic/diastolic as string e.g. "120/80" */
  @Column({ type: 'varchar', length: 20, nullable: true })
  bloodPressure: string;

  /** Heart Rate in BPM */
  @Column({ type: 'int', nullable: true })
  heartRate: number;

  /** Oxygen Saturation percentage */
  @Column({ type: 'decimal', precision: 4, scale: 1, nullable: true })
  oxygenSaturation: number;

  /** Blood Sugar in mg/dL */
  @Column({ type: 'decimal', precision: 6, scale: 1, nullable: true })
  bloodSugar: number;

  /** Respiratory rate (breaths per minute) */
  @Column({ type: 'int', nullable: true })
  respiratoryRate: number;

  /** Weight in kg */
  @Column({ type: 'decimal', precision: 5, scale: 1, nullable: true })
  weight: number;

  @Column({ type: 'text', nullable: true })
  notes: string;

  /** Who logged these vitals */
  @Column({ type: 'uuid', name: 'logged_by_id' })
  loggedById: string;

  @Column({ type: 'timestamptz', name: 'logged_at' })
  loggedAt: Date;

  /** Flag if any vital is out of normal range */
  @Column({ type: 'boolean', default: false })
  hasAbnormalValues: boolean;

  @CreateDateColumn({ type: 'timestamptz' })
  createdAt: Date;
}
