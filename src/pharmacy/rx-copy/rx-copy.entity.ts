import { Column, Entity, Index } from 'typeorm';
import { BaseClinicScopedEntity } from 'src/common/base/base-clinic-scoped.entity';
import { getEncryptionTransformer } from 'src/encryption/encryption-transformer.factory';

export type RxCopyLineStatus = 'SERVED' | 'PARTIAL' | 'SUBSTITUTED' | 'NOT_SERVED' | 'REFUSED';

export interface RxCopyLine {
  /** prescription_item id (Shiffa) or pharmacy_external_prescription_item id (paper) */
  itemId: string;
  name: string;
  dci: string | null;
  dosage: string | null;
  form: string | null;
  frequency: string | null;
  durationDays: number | null;
  prescribedQty: number;
  servedQty: number;
  status: RxCopyLineStatus;
  /** what was handed over for this line (all dispenses of this pharmacy) */
  products: Array<{ productId: string; name: string; qty: number; substitution: boolean; reason: string | null; dispenseNumber: string; at: string }>;
  /** pharmacist's note, e.g. why it was not served */
  note: string | null;
}

/**
 * The pharmacy's own copy of a prescription it worked on (one per pharmacy and prescription):
 * every prescribed line as it was, what this pharmacy served or not, substitutions, and the
 * pharmacist's notes. The shared prescription (doctor / patient view) is not this copy.
 */
@Entity('pharmacy_rx_copy')
@Index('UQ_pharmacy_rx_copy_rx', ['clinicId', 'prescriptionId'], { unique: true, where: '"prescription_id" IS NOT NULL' })
@Index('UQ_pharmacy_rx_copy_ext', ['clinicId', 'externalPrescriptionId'], { unique: true, where: '"external_prescription_id" IS NOT NULL' })
export class PharmacyRxCopyEntity extends BaseClinicScopedEntity {
  @Column({ type: 'varchar', length: 10 })
  source: 'RX' | 'EXTERNAL';

  @Column({ type: 'uuid', name: 'prescription_id', nullable: true })
  prescriptionId: string | null;

  @Column({ type: 'uuid', name: 'external_prescription_id', nullable: true })
  externalPrescriptionId: string | null;

  @Index('IDX_pharmacy_rx_copy_patient')
  @Column({ type: 'uuid', name: 'patient_id', nullable: true })
  patientId: string | null;

  /** Snapshots, like the dispensing register */
  @Column({ type: 'varchar', length: 150, name: 'patient_name', nullable: true })
  patientName: string | null;

  @Column({ type: 'varchar', length: 150, name: 'prescriber_name', nullable: true })
  prescriberName: string | null;

  @Column({ type: 'varchar', length: 40, name: 'prescription_number', nullable: true })
  prescriptionNumber: string | null;

  @Column({ type: 'date', name: 'prescription_date', nullable: true })
  prescriptionDate: string | null;

  /** OPEN (nothing served yet) · PARTIAL · COMPLETE (every line served or closed) */
  @Column({ type: 'varchar', length: 12, default: 'OPEN' })
  status: 'OPEN' | 'PARTIAL' | 'COMPLETE';

  /** RxCopyLine[] as JSON, encrypted at rest (medicine names are health data) */
  @Column({ type: 'text', transformer: getEncryptionTransformer() })
  lines: string;

  @Column({ type: 'text', nullable: true, transformer: getEncryptionTransformer() })
  note: string | null;

  @Column({ type: 'int', name: 'dispense_count', default: 0 })
  dispenseCount: number;

  @Column({ type: 'timestamptz', name: 'last_dispensed_at', nullable: true })
  lastDispensedAt: Date | null;
}
