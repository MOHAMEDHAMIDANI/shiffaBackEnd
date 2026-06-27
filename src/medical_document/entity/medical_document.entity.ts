import { AppointmentEntity } from 'src/appointment/entity/appointment.entity';
import { ClinicBranchEntity } from 'src/clinic_branch/entity/clinic_branch.entity';
import { security_level, uploader_type } from 'src/common/enum/all.enum';
import {
  getEncryptionTransformer,
  getEncryptionArrayTransformer,
} from 'src/encryption/encryption-transformer.factory';
import { PatientEntity } from 'src/patient/entity/patient.entity';
import { UserEntity } from 'src/user/entity/user.entity';
import {
  Entity,
  PrimaryGeneratedColumn,
  Column,
  ManyToOne,
  JoinColumn,
  CreateDateColumn,
  Index,
} from 'typeorm';

@Entity('medical_document')
export class MedicalDocumentEntity {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @ManyToOne(() => UserEntity, { nullable: true })
  @JoinColumn({ name: 'user_id' })
  user: UserEntity;

  @Column({ name: 'user_id', nullable: true })
  userId: string;

  @ManyToOne(() => PatientEntity, { nullable: true })
  @JoinColumn({ name: 'patient_id' })
  patient: PatientEntity;

  @Column({ name: 'patient_id', nullable: true })
  @Index()
  patientId: string;

  @ManyToOne(() => ClinicBranchEntity, { nullable: true })
  @JoinColumn({ name: 'branch_id' })
  branch: ClinicBranchEntity;

  /** The branch that created/uploaded this document (nullable for legacy data) */
  @Column({ name: 'branch_id', nullable: true })
  @Index()
  branchId: string;

  @Column({ name: 'uploader_id', type: 'uuid' })
  uploaderId: string;

  @ManyToOne(() => UserEntity, { nullable: true })
  @JoinColumn({ name: 'uploader_id' })
  uploader: UserEntity;

  @Column({ type: 'enum', enum: uploader_type })
  uploaderType: uploader_type;

  @Column({ type: 'varchar', length: 100 })
  documentType: string;

  @Column({ type: 'text', transformer: getEncryptionTransformer() })
  title: string;

  @Column({ type: 'text', transformer: getEncryptionTransformer() })
  fileUrl: string;

  @Column({
    type: 'text',
    unique: true,
    transformer: getEncryptionTransformer(),
  })
  fileHash: string;

  @Column({
    type: 'text',
    nullable: true,
    transformer: getEncryptionTransformer(),
  })
  thumbnailUrl: string;

  @Column({ type: 'int' })
  fileSize: number;

  @Column({ type: 'varchar', length: 10 })
  fileExtension: string;

  @Column({
    type: 'text',
    nullable: true,
    transformer: getEncryptionTransformer(),
  })
  description: string;

  @ManyToOne(() => AppointmentEntity, { nullable: true })
  @JoinColumn({ name: 'appointment_id' })
  appointment: AppointmentEntity;

  @Column({ name: 'appointment_id', nullable: true })
  appointmentId: string;

  @CreateDateColumn({ type: 'timestamptz' })
  createdAt: Date;

  @Column({ type: 'timestamptz', nullable: true })
  expiresAt: Date;

  @Column({
    type: 'enum',
    enum: security_level,
    default: security_level.PRIVATE,
  })
  securityLevel: security_level;

  @Column({ type: 'boolean', default: false })
  isVerified: boolean;

  @ManyToOne(() => UserEntity, { nullable: true })
  @JoinColumn({ name: 'verified_by' })
  verifiedBy: UserEntity;

  @Column({ name: 'verified_by', nullable: true })
  verifiedById: string;

  @Column({
    type: 'text',
    nullable: true,
    transformer: getEncryptionArrayTransformer(),
  })
  tags: string[];

  @Column({ type: 'int', default: 1 })
  pages: number;

  @Column({ type: 'date' })
  documentDate: Date;

  @Column({
    type: 'jsonb',
    nullable: true,
    transformer: getEncryptionTransformer(),
  })
  encryptionMetadata: string;

  @Column({ type: 'boolean', default: false })
  isArchived: boolean;
}
