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
import { ClinicBranchEntity } from 'src/clinic_branch/entity/clinic_branch.entity';

/**
 * Junction table: tracks which clinics have access to a patient.
 * A patient can visit multiple clinics, and each clinic should only
 * see documents/records that belong to them (or that the patient shared).
 */
@Entity('patient_clinic')
@Unique(['patientId', 'branchId'])
export class PatientClinicEntity {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @ManyToOne(() => PatientEntity, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'patient_id' })
  patient: PatientEntity;

  @Column({ name: 'patient_id' })
  @Index()
  patientId: string;

  @ManyToOne(() => ClinicBranchEntity, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'branch_id' })
  branch: ClinicBranchEntity;

  @Column({ name: 'branch_id' })
  @Index()
  branchId: string;

  @Column({ type: 'boolean', default: true })
  isActive: boolean;

  @CreateDateColumn({ type: 'timestamptz' })
  linkedAt: Date;
}
