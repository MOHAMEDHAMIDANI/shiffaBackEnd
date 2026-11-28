import { Column, CreateDateColumn, Entity, PrimaryGeneratedColumn } from 'typeorm';
import { getEncryptionTransformer } from 'src/encryption/encryption-transformer.factory';

export type ExternalResultSource = 'FACILITY' | 'PATIENT';
export type ExternalResultStatus = 'SUBMITTED' | 'CORRECTED' | 'REVIEWED' | 'REJECTED';

/** A result deposited for a paper order by a facility outside Shiffa, or by the patient. */
@Entity('external_result_submission')
export class ExternalResultSubmissionEntity {
  @PrimaryGeneratedColumn('uuid') id: string;
  @Column({ name: 'order_id', type: 'uuid' }) orderId: string;
  @Column({ type: 'varchar', length: 10, default: 'FACILITY' }) source: ExternalResultSource;
  @Column({ name: 'facility_name', type: 'text', nullable: true, transformer: getEncryptionTransformer() }) facilityName: string | null;
  @Column({ name: 'facility_wilaya', type: 'varchar', length: 60, nullable: true }) facilityWilaya: string | null;
  @Column({ name: 'phone_hash', type: 'varchar', length: 64, nullable: true }) phoneHash: string | null;
  @Column({ name: 'phone_encrypted', type: 'text', nullable: true, transformer: getEncryptionTransformer() }) phone: string | null;
  @Column({ name: 'submitted_by_user_id', type: 'uuid', nullable: true }) submittedByUserId: string | null;
  @Column({ name: 'document_ids', type: 'uuid', array: true, default: '{}' }) documentIds: string[];
  @Column({ type: 'text', nullable: true, transformer: getEncryptionTransformer() }) note: string | null;
  @Column({ type: 'varchar', length: 10, default: 'SUBMITTED' }) status: ExternalResultStatus;
  @Column({ type: 'int', default: 1 }) version: number;
  @Column({ name: 'ip_hash', type: 'varchar', length: 64, nullable: true }) ipHash: string | null;
  @Column({ name: 'reviewed_by', type: 'uuid', nullable: true }) reviewedBy: string | null;
  @Column({ name: 'reviewed_at', type: 'timestamptz', nullable: true }) reviewedAt: Date | null;
  @CreateDateColumn({ name: 'created_at', type: 'timestamptz' }) createdAt: Date;
}

/** SMS code proving the depositing facility's phone (hashes only). */
@Entity('external_result_otp')
export class ExternalResultOtpEntity {
  @PrimaryGeneratedColumn('uuid') id: string;
  @Column({ name: 'order_id', type: 'uuid' }) orderId: string;
  @Column({ name: 'phone_hash', type: 'varchar', length: 64 }) phoneHash: string;
  @Column({ name: 'code_hash', type: 'varchar', length: 64 }) codeHash: string;
  @Column({ type: 'int', default: 0 }) attempts: number;
  @Column({ name: 'expires_at', type: 'timestamptz' }) expiresAt: Date;
  @Column({ name: 'used_at', type: 'timestamptz', nullable: true }) usedAt: Date | null;
  @Column({ name: 'ip_hash', type: 'varchar', length: 64, nullable: true }) ipHash: string | null;
  @CreateDateColumn({ name: 'created_at', type: 'timestamptz' }) createdAt: Date;
}
