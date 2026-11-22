import { AppointmentEntity } from 'src/appointment/entity/appointment.entity';
import { ClinicBranchEntity } from 'src/clinic_branch/entity/clinic_branch.entity';
import { security_level, uploader_type } from 'src/common/enum/all.enum';
import {
  getEncryptionTransformer,
  getEncryptionArrayTransformer,
} from 'src/encryption/encryption-transformer.factory';
import { PatientEntity } from 'src/patient/entity/patient.entity';
import { UserEntity } from 'src/user/entity/user.entity';
import { VisitEntity } from 'src/visit/entity/visit.entity';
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

  @Column({ name: 'uploader_id', type: 'uuid', nullable: true })
  uploaderId: string | null;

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
    select: false,
  })
  encryptionMetadata: string;

  @Column({ type: 'boolean', default: false })
  isArchived: boolean;

  @Column({ type: 'uuid', name: 'visit_id', nullable: true })
  @Index()
  visitId: string;

  @ManyToOne(() => VisitEntity, { onDelete: 'SET NULL', nullable: true })
  @JoinColumn({ name: 'visit_id' })
  visit?: VisitEntity;

  // ─── v2 chunked encryption columns ─────────────────────────────────────────
  // Default 1 = legacy single-blob format. 2 = chunked + range-streamable format.
  @Column({ type: 'int', default: 1 })
  formatVersion: number;

  /**
   * Base Supabase object path (without extension) for v2 files.
   * The .enc and .manifest.enc objects are stored at:
   *   {storagePath}.enc
   *   {storagePath}.manifest.enc
   * For v1 files this is null; use fileUrl instead.
   */
  @Column({
    name: 'storage_path',
    type: 'text',
    nullable: true,
    transformer: getEncryptionTransformer(),
    select: false,
  })
  storagePath: string | null;

  /** IV for the encrypted manifest (base64). Stored in DB; never in the manifest itself. */
  @Column({
    name: 'manifest_iv',
    type: 'text',
    nullable: true,
    transformer: getEncryptionTransformer(),
    select: false,
  })
  manifestIv: string | null;

  /** GCM auth tag for the encrypted manifest (base64). */
  @Column({
    name: 'manifest_tag',
    type: 'text',
    nullable: true,
    transformer: getEncryptionTransformer(),
    select: false,
  })
  manifestTag: string | null;

  /**
   * This file's own random data key (base64), encrypted at rest with the master
   * key like any sensitive column. Set when manifestKeyVersion = 'dek'.
   * Rotating the master key only re-encrypts this value.
   */
  @Column({
    name: 'data_key',
    type: 'text',
    nullable: true,
    transformer: getEncryptionTransformer(),
    select: false,
  })
  dataKey: string | null;

  /** Key used for the manifest + chunks: a master key version ('v1', 'v2'…) or 'dek' (= dataKey). */
  @Column({
    name: 'manifest_key_version',
    type: 'text',
    nullable: true,
    select: false,
  })
  manifestKeyVersion: string | null;

  /**
   * Timestamp when a v1 file was successfully migrated to v2 chunked format.
   * The original v1 .enc blob is kept for 30 days after this date as a rollback window,
   * then deleted by the weekly cleanup job.
   */
  @Column({ name: 'v1_migrated_at', type: 'timestamptz', nullable: true })
  v1MigratedAt: Date | null;

  /**
   * A random UUID token generated only when securityLevel === PUBLIC.
   * Used to build a shareable unauthenticated URL: /doc/<publicToken>
   */
  @Column({ name: 'public_token', type: 'text', nullable: true, unique: true })
  publicToken: string | null;

  /** Timestamp when the public token was generated. */
  @Column({
    name: 'public_token_created_at',
    type: 'timestamptz',
    nullable: true,
  })
  publicTokenCreatedAt: Date | null;

  /** Share links (imaging) expire; null keeps the old PUBLIC-document behaviour. */
  @Column({ name: 'public_token_expires_at', type: 'timestamptz', nullable: true })
  publicTokenExpiresAt: Date | null;
}
