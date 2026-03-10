import { ClinicEntity } from 'src/clinic/entity/clinic.entity';
import {
  Column,
  CreateDateColumn,
  Entity,
  Index,
  JoinColumn,
  ManyToOne,
  PrimaryGeneratedColumn,
  Unique,
} from 'typeorm';
import { PatientEntity } from './patient.entity';

/**
 * Junction table: tracks which clinics have access to a patient.
 * A patient can visit multiple clinics, and each clinic should only
 * see documents/records that belong to them (or that the patient shared).
 */
@Entity('patient_clinic')
@Unique(['patientId', 'clinicId'])
export class PatientClinicEntity {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @ManyToOne(() => PatientEntity, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'patient_id' })
  patient: PatientEntity;

  @Column({ name: 'patient_id' })
  @Index()
  patientId: string;

  @ManyToOne(() => ClinicEntity, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'clinic_id' })
  clinic: ClinicEntity;

  @Column({ name: 'clinic_id' })
  @Index()
  clinicId: string;

  @Column({ type: 'boolean', default: true })
  isActive: boolean;

  @CreateDateColumn({ type: 'timestamptz' })
  linkedAt: Date;
}
