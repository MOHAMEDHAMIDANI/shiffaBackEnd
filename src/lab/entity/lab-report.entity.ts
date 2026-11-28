import { Column, CreateDateColumn, Entity, PrimaryGeneratedColumn } from 'typeorm';
import { getEncryptionTransformer } from 'src/encryption/encryption-transformer.factory';

export type LabReportStatus = 'SIGNED' | 'SUPERSEDED';

/**
 * A signed version of a lab report. The biologist (a doctor linked to the
 * lab) signs the biologically validated values; the canonical payload is
 * rebuilt from the values to verify it (see labReportCanonical).
 */
@Entity('lab_report')
export class LabReportEntity {
  @PrimaryGeneratedColumn('uuid') id: string;
  @Column({ name: 'order_id', type: 'uuid' }) orderId: string;
  @Column({ type: 'int', default: 1 }) version: number;
  @Column({ type: 'varchar', length: 12, default: 'SIGNED' }) status: LabReportStatus;
  @Column({ type: 'boolean', default: false }) partial: boolean;
  @Column({ type: 'text', nullable: true, transformer: getEncryptionTransformer() }) comment: string | null;
  @Column({ name: 'signed_at', type: 'timestamptz', nullable: true }) signedAt: Date | null;
  @Column({ name: 'signed_by_doctor_id', type: 'uuid', nullable: true }) signedByDoctorId: string | null;
  @Column({ name: 'signed_by_user_id', type: 'uuid', nullable: true }) signedByUserId: string | null;
  @Column({ name: 'canonical_hash', type: 'varchar', length: 64, nullable: true }) canonicalHash: string | null;
  @Column({ name: 'doc_signature', type: 'text', nullable: true }) docSignature: string | null;
  @Column({ name: 'qr_token', type: 'varchar', length: 64 }) qrToken: string;
  @CreateDateColumn({ name: 'created_at', type: 'timestamptz' }) createdAt: Date;
}
