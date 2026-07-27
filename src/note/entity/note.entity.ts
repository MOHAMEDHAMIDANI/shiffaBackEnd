import { AppointmentEntity } from 'src/appointment/entity/appointment.entity';
import { ClinicBranchEntity } from 'src/clinic_branch/entity/clinic_branch.entity';
import { document_status } from 'src/common/enum/all.enum';
import { DoctorEntity } from 'src/doctor/entity/doctor.entity';
import {
  getEncryptionTransformer,
  getEncryptionArrayTransformer,
} from 'src/encryption/encryption-transformer.factory';
import { UserEntity } from 'src/user/entity/user.entity';
import { PatientEntity } from 'src/patient/entity/patient.entity';
import { VisitEntity } from 'src/visit/entity/visit.entity';
import {
  Entity,
  PrimaryGeneratedColumn,
  Column,
  ManyToOne,
  JoinColumn,
  CreateDateColumn,
  UpdateDateColumn,
  Index,
} from 'typeorm';

@Entity('note')
export class NoteEntity {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column({ type: 'text', transformer: getEncryptionTransformer() })
  title: string;

  @Column({ type: 'text', transformer: getEncryptionTransformer() })
  content: string;

  @Column({ type: 'varchar', length: 50 })
  noteType: string;

  @ManyToOne(() => PatientEntity, { nullable: false, eager: false })
  @JoinColumn({ name: 'patient_id' })
  patient: PatientEntity;

  @Column({ name: 'patient_id' })
  @Index()
  patientId: string;

  @ManyToOne(() => AppointmentEntity, { nullable: true })
  @JoinColumn({ name: 'appointment_id' })
  appointment: AppointmentEntity;

  @Column({ name: 'appointment_id', nullable: true })
  appointmentId: string;

  @ManyToOne(() => UserEntity)
  @JoinColumn({ name: 'user_id' })
  user: UserEntity;

  @Column({ name: 'user_id' })
  userId: string;

  @ManyToOne(() => ClinicBranchEntity)
  @JoinColumn({ name: 'branch_id' })
  branch: ClinicBranchEntity;

  @Column({ name: 'branch_id' })
  @Index()
  branchId: string;

  @ManyToOne(() => DoctorEntity, { nullable: true })
  @JoinColumn({ name: 'doctor_id' })
  doctor: DoctorEntity;

  @Column({ name: 'doctor_id', nullable: true })
  doctorId: string;

  @Column({ type: 'boolean', default: false })
  isAfterVisitNote: boolean;

  @Column({ type: 'uuid', name: 'visit_id', nullable: true })
  @Index()
  visitId: string;

  @ManyToOne(() => VisitEntity, { onDelete: 'SET NULL', nullable: true })
  @JoinColumn({ name: 'visit_id' })
  visit?: VisitEntity;

  @Column({
    type: 'text',
    nullable: true,
    transformer: getEncryptionTransformer(),
  })
  summary: string;

  @Column({
    type: 'text',
    nullable: true,
    transformer: getEncryptionTransformer(),
  })
  followUpInstructions: string;

  @Column({
    type: 'text',
    nullable: true,
    transformer: getEncryptionTransformer(),
  })
  prescriptionDetails: string;

  @Column({
    type: 'text',
    nullable: true,
    transformer: getEncryptionArrayTransformer(),
  })
  diagnosisCodes: string[];

  @Column({
    type: 'enum',
    enum: document_status,
    default: document_status.DRAFT,
  })
  status: document_status;

  @Column({
    type: 'text',
    nullable: true,
    transformer: getEncryptionTransformer(),
  })
  signatureUrl: string;

  @Column({ type: 'boolean', default: false })
  isPatientAcknowledged: boolean;

  @Column({ type: 'date', nullable: true })
  nextAppointmentDate: Date;

  @Column({ type: 'boolean', default: false })
  @Index()
  isVisibleToPatient: boolean;

  @CreateDateColumn({ type: 'timestamptz' })
  createdAt: Date;

  @UpdateDateColumn({ type: 'timestamptz' })
  updatedAt: Date;
}
