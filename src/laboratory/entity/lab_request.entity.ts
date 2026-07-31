import { DoctorEntity } from 'src/doctor/entity/doctor.entity';
import { PatientEntity } from 'src/patient/entity/patient.entity';
import { LaboratoryEntity } from './laboratory.entity';
import {
  lab_request_status,
  lab_request_urgency,
} from 'src/common/enum/all.enum';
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

@Entity('lab_request')
@Index(['patientId', 'status'])
@Index(['labId', 'status'])
export class LabRequestEntity {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @ManyToOne(() => DoctorEntity, { nullable: true })
  @JoinColumn({ name: 'doctor_id' })
  doctor: DoctorEntity;

  @Column({ name: 'doctor_id', type: 'uuid', nullable: true })
  doctorId: string | null;

  @ManyToOne(() => PatientEntity, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'patient_id' })
  patient: PatientEntity;

  @Index()
  @Column({ name: 'patient_id', type: 'uuid' })
  patientId: string;

  @ManyToOne(() => LaboratoryEntity, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'lab_id' })
  lab: LaboratoryEntity;

  @Index()
  @Column({ name: 'lab_id', type: 'uuid' })
  labId: string;

  /** JSONB: [{ testName, testCode, category }] */
  @Column({ type: 'jsonb', default: [] })
  requestedTests: any[];

  @Column({
    type: 'enum',
    enum: lab_request_urgency,
    default: lab_request_urgency.ROUTINE,
  })
  urgency: lab_request_urgency;

  @Index()
  @Column({
    type: 'enum',
    enum: lab_request_status,
    default: lab_request_status.PENDING,
  })
  status: lab_request_status;

  @Column({ type: 'text', nullable: true })
  notes: string;

  /** Estimated completion time set by the lab on acceptance */
  @Column({ type: 'timestamptz', name: 'estimated_completion', nullable: true })
  estimatedCompletion: Date | null;

  @Column({ type: 'uuid', name: 'clinic_id', nullable: true })
  clinicId: string | null;

  @CreateDateColumn({ type: 'timestamptz' })
  createdAt: Date;

  @UpdateDateColumn({ type: 'timestamptz' })
  updatedAt: Date;
}
