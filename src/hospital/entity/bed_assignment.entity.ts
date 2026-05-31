import { PatientEntity } from 'src/patient/entity/patient.entity';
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
import { BedEntity } from './bed.entity';

@Entity('bed_assignment')
@Index(['bedId', 'dischargeDate'], { where: '"discharge_date" IS NULL' })
export class BedAssignmentEntity {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @ManyToOne(() => BedEntity, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'bed_id' })
  bed: BedEntity;

  @Index()
  @Column({ name: 'bed_id', type: 'uuid' })
  bedId: string;

  @ManyToOne(() => PatientEntity, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'patient_id' })
  patient: PatientEntity;

  @Index()
  @Column({ name: 'patient_id', type: 'uuid' })
  patientId: string;

  /** Linked inpatient admission */
  @Column({ name: 'admission_id', type: 'uuid', nullable: true })
  admissionId: string | null;

  @Column({ type: 'timestamptz', name: 'admission_date' })
  admissionDate: Date;

  @Column({ type: 'timestamptz', name: 'discharge_date', nullable: true })
  dischargeDate: Date | null;

  @Column({ type: 'text', nullable: true })
  reason: string;

  @Column({ type: 'uuid', name: 'assigned_by_id', nullable: true })
  assignedById: string | null;

  @CreateDateColumn({ type: 'timestamptz' })
  createdAt: Date;

  @UpdateDateColumn({ type: 'timestamptz' })
  updatedAt: Date;
}
