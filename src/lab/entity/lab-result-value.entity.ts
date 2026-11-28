import { Column, Entity, PrimaryGeneratedColumn } from 'typeorm';
import { getEncryptionTransformer } from 'src/encryption/encryption-transformer.factory';

export interface LabResultHistoryEntry {
  value: string | null;
  flag: string;
  by: string | null;
  at: string;
}

/**
 * The result of one order item. Reference range and unit are copied at entry
 * time, so a later range change never rewrites an old result. Every change
 * is kept in `history`.
 */
@Entity('lab_result_value')
export class LabResultValueEntity {
  @PrimaryGeneratedColumn('uuid') id: string;
  @Column({ name: 'order_item_id', type: 'uuid', unique: true }) orderItemId: string;
  @Column({ name: 'patient_id', type: 'uuid' }) patientId: string;
  @Column({ name: 'test_id', type: 'uuid' }) testId: string;
  @Column({ name: 'value_num', type: 'numeric', precision: 14, scale: 4, nullable: true }) valueNum: string | null;
  @Column({ name: 'value_text', type: 'varchar', length: 500, nullable: true }) valueText: string | null;
  @Column({ type: 'varchar', length: 30, nullable: true }) unit: string | null;
  @Column({ name: 'ref_low', type: 'numeric', precision: 12, scale: 4, nullable: true }) refLow: string | null;
  @Column({ name: 'ref_high', type: 'numeric', precision: 12, scale: 4, nullable: true }) refHigh: string | null;
  @Column({ name: 'ref_text', type: 'varchar', length: 200, nullable: true }) refText: string | null;
  @Column({ type: 'varchar', length: 2, default: 'N' }) flag: string;
  @Column({ name: 'delta_flag', type: 'boolean', default: false }) deltaFlag: boolean;
  @Column({ name: 'previous_value', type: 'numeric', precision: 14, scale: 4, nullable: true }) previousValue: string | null;
  @Column({ name: 'previous_at', type: 'timestamptz', nullable: true }) previousAt: Date | null;
  @Column({ type: 'text', nullable: true, transformer: getEncryptionTransformer() }) comment: string | null;
  @Column({ name: 'entered_by', type: 'uuid', nullable: true }) enteredBy: string | null;
  @Column({ name: 'entered_at', type: 'timestamptz', nullable: true }) enteredAt: Date | null;
  @Column({ name: 'tech_validated_by', type: 'uuid', nullable: true }) techValidatedBy: string | null;
  @Column({ name: 'tech_validated_at', type: 'timestamptz', nullable: true }) techValidatedAt: Date | null;
  @Column({ name: 'bio_validated_by', type: 'uuid', nullable: true }) bioValidatedBy: string | null;
  @Column({ name: 'bio_validated_at', type: 'timestamptz', nullable: true }) bioValidatedAt: Date | null;
  @Column({ name: 'critical_notified_at', type: 'timestamptz', nullable: true }) criticalNotifiedAt: Date | null;
  @Column({ name: 'critical_acked_at', type: 'timestamptz', nullable: true }) criticalAckedAt: Date | null;
  @Column({ name: 'critical_acked_by', type: 'uuid', nullable: true }) criticalAckedBy: string | null;
  @Column({ type: 'int', default: 1 }) version: number;
  @Column({ type: 'jsonb', default: () => "'[]'" }) history: LabResultHistoryEntry[];
}
