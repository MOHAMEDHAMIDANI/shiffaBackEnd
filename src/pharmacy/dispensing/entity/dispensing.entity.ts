import { Column, CreateDateColumn, Entity, Index, JoinColumn, ManyToOne, OneToMany, PrimaryGeneratedColumn } from 'typeorm';
import { BaseClinicScopedEntity } from 'src/common/base/base-clinic-scoped.entity';

export enum DispenseChannel {
  /** QR / verification token printed on a Shiffa prescription */
  QR = 'QR',
  /** Patient search (phone + birth year) */
  SEARCH = 'SEARCH',
  /** Patient sent the prescription to this pharmacy (plan step 08) */
  REQUEST = 'REQUEST',
  /** Paper prescription from a prescriber outside Shiffa */
  EXTERNAL = 'EXTERNAL',
}

export enum SubstitutionReason {
  GENERIC = 'GENERIC',
  OUT_OF_STOCK = 'OUT_OF_STOCK',
  PATIENT_REQUEST = 'PATIENT_REQUEST',
  PRESCRIBER_APPROVED = 'PRESCRIBER_APPROVED',
}

/**
 * One dispensing event (plan step 07). A prescription can be dispensed in
 * several events (partial dispensing); each event creates one linked sale.
 */
@Entity('pharmacy_dispense')
@Index('IDX_pharmacy_dispense_clinic_date', ['clinicId', 'createdAt'])
export class PrescriptionDispenseEntity extends BaseClinicScopedEntity {
  /** Branch whose stock was used (branch scoping) */
  @Column({ type: 'uuid', name: 'branch_id', nullable: true })
  branchId: string | null;

  @Column({ type: 'varchar', length: 40 })
  number: string;

  @Index()
  @Column({ type: 'uuid', name: 'prescription_id', nullable: true })
  prescriptionId: string | null;

  @Index()
  @Column({ type: 'uuid', name: 'external_prescription_id', nullable: true })
  externalPrescriptionId: string | null;

  @Column({ type: 'uuid', name: 'pharmacy_request_id', nullable: true })
  pharmacyRequestId: string | null;

  @Column({ type: 'uuid', name: 'patient_id', nullable: true })
  patientId: string | null;

  /** Snapshot for the register / history (patient data is encrypted elsewhere) */
  @Column({ type: 'varchar', length: 150, name: 'patient_name', nullable: true })
  patientName: string | null;

  @Column({ type: 'varchar', length: 150, name: 'prescriber_name', nullable: true })
  prescriberName: string | null;

  @Column({ type: 'varchar', length: 40, name: 'prescription_number', nullable: true })
  prescriptionNumber: string | null;

  @Column({ type: 'uuid', name: 'pharmacist_id' })
  pharmacistId: string;

  @Column({ type: 'uuid', name: 'sale_id', nullable: true })
  saleId: string | null;

  @Column({ type: 'varchar', length: 10 })
  channel: DispenseChannel;

  @Column({ type: 'boolean', name: 'is_partial', default: false })
  isPartial: boolean;

  @Column({ type: 'varchar', length: 500, nullable: true })
  notes: string | null;

  @OneToMany(() => PrescriptionDispenseItemEntity, (i) => i.dispense, { cascade: true })
  items?: PrescriptionDispenseItemEntity[];
}

@Entity('pharmacy_dispense_item')
export class PrescriptionDispenseItemEntity {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Index()
  @Column({ type: 'uuid', name: 'dispense_id' })
  dispenseId: string;

  @ManyToOne(() => PrescriptionDispenseEntity, (d) => d.items, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'dispense_id' })
  dispense?: PrescriptionDispenseEntity;

  @Column({ type: 'uuid', name: 'prescription_item_id', nullable: true })
  prescriptionItemId: string | null;

  @Column({ type: 'uuid', name: 'external_item_id', nullable: true })
  externalItemId: string | null;

  /** What the doctor prescribed (snapshot) */
  @Column({ type: 'varchar', length: 255, name: 'prescribed_name' })
  prescribedName: string;

  @Column({ type: 'uuid', name: 'product_id' })
  productId: string;

  @Column({ type: 'varchar', length: 255, name: 'product_name' })
  productName: string;

  @Column({ type: 'int' })
  qty: number;

  @Column({ type: 'boolean', name: 'is_substitution', default: false })
  isSubstitution: boolean;

  @Column({ type: 'varchar', length: 25, name: 'substitution_reason', nullable: true })
  substitutionReason: SubstitutionReason | null;

  @Column({ type: 'varchar', length: 255, nullable: true })
  notes: string | null;
}

/** Paper prescription from a prescriber outside Shiffa (plan step 07, channel D). */
@Entity('pharmacy_external_prescription')
export class ExternalPrescriptionEntity extends BaseClinicScopedEntity {
  @Column({ type: 'varchar', length: 150, name: 'prescriber_name' })
  prescriberName: string;

  @Column({ type: 'varchar', length: 100, name: 'prescriber_specialty', nullable: true })
  prescriberSpecialty: string | null;

  @Column({ type: 'varchar', length: 30, name: 'prescriber_phone', nullable: true })
  prescriberPhone: string | null;

  /** N° d'inscription à l'Ordre des médecins */
  @Column({ type: 'varchar', length: 40, name: 'prescriber_order_number', nullable: true })
  prescriberOrderNumber: string | null;

  @Column({ type: 'varchar', length: 150, name: 'prescriber_facility', nullable: true })
  prescriberFacility: string | null;

  @Column({ type: 'date', name: 'prescription_date' })
  prescriptionDate: string;

  @Column({ type: 'uuid', name: 'patient_id', nullable: true })
  patientId: string | null;

  @Column({ type: 'varchar', length: 150, name: 'patient_name' })
  patientName: string;

  @Column({ type: 'varchar', length: 30, name: 'patient_phone', nullable: true })
  patientPhone: string | null;

  @Column({ type: 'int', name: 'patient_birth_year', nullable: true })
  patientBirthYear: number | null;

  @Column({ type: 'varchar', length: 500, name: 'scan_url', nullable: true })
  scanUrl: string | null;

  @Column({ type: 'varchar', length: 500, nullable: true })
  notes: string | null;

  @Column({ type: 'varchar', length: 25, name: 'dispensing_status', default: 'NOT_DISPENSED' })
  dispensingStatus: 'NOT_DISPENSED' | 'PARTIALLY_DISPENSED' | 'DISPENSED';

  @OneToMany(() => ExternalPrescriptionItemEntity, (i) => i.prescription, { cascade: true })
  items?: ExternalPrescriptionItemEntity[];
}

@Entity('pharmacy_external_prescription_item')
export class ExternalPrescriptionItemEntity {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Index()
  @Column({ type: 'uuid', name: 'external_prescription_id' })
  externalPrescriptionId: string;

  @ManyToOne(() => ExternalPrescriptionEntity, (p) => p.items, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'external_prescription_id' })
  prescription?: ExternalPrescriptionEntity;

  @Column({ type: 'uuid', name: 'medication_id', nullable: true })
  medicationId: string | null;

  @Column({ type: 'uuid', name: 'product_id', nullable: true })
  productId: string | null;

  @Column({ type: 'varchar', length: 255 })
  name: string;

  @Column({ type: 'varchar', length: 100, nullable: true })
  dosage: string | null;

  @Column({ type: 'varchar', length: 150, nullable: true })
  frequency: string | null;

  @Column({ type: 'int', name: 'duration_days', nullable: true })
  durationDays: number | null;

  @Column({ type: 'int', default: 1 })
  quantity: number;

  @Column({ type: 'int', name: 'dispensed_qty', default: 0 })
  dispensedQty: number;

  @Column({ type: 'varchar', length: 255, nullable: true })
  instructions: string | null;

  @Column({ type: 'int', default: 0 })
  position: number;
}

/**
 * Registre des psychotropes / stupéfiants (legal register). Append-only:
 * one entry per controlled product dispensed.
 */
@Entity('pharmacy_psychotrope_register')
@Index('IDX_pharmacy_psy_register_clinic_date', ['clinicId', 'createdAt'])
export class PsychotropeRegisterEntryEntity {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column({ type: 'uuid', name: 'clinic_id' })
  clinicId: string;

  /** Sequential per pharmacy and year: PSY-2026-000001 */
  @Column({ type: 'varchar', length: 40, name: 'entry_number' })
  entryNumber: string;

  @Column({ type: 'uuid', name: 'product_id' })
  productId: string;

  @Column({ type: 'varchar', length: 255, name: 'product_name' })
  productName: string;

  @Column({ type: 'varchar', length: 30, name: 'psychotrope_list', nullable: true })
  psychotropeList: string | null;

  @Column({ type: 'uuid', name: 'lot_id' })
  lotId: string;

  @Column({ type: 'varchar', length: 100, name: 'batch_number' })
  batchNumber: string;

  @Column({ type: 'int' })
  qty: number;

  @Column({ type: 'int', name: 'stock_after' })
  stockAfter: number;

  @Column({ type: 'uuid', name: 'dispense_id' })
  dispenseId: string;

  @Column({ type: 'varchar', length: 40, name: 'prescription_number', nullable: true })
  prescriptionNumber: string | null;

  @Column({ type: 'varchar', length: 150, name: 'prescriber_name' })
  prescriberName: string;

  @Column({ type: 'varchar', length: 40, name: 'prescriber_order_number', nullable: true })
  prescriberOrderNumber: string | null;

  @Column({ type: 'varchar', length: 150, name: 'patient_name' })
  patientName: string;

  @Column({ type: 'varchar', length: 255, name: 'patient_address', nullable: true })
  patientAddress: string | null;

  /** ID document shown at the counter, e.g. "CNI 123456789" */
  @Column({ type: 'varchar', length: 80, name: 'patient_id_document' })
  patientIdDocument: string;

  @Column({ type: 'uuid', name: 'pharmacist_id' })
  pharmacistId: string;

  @CreateDateColumn({ type: 'timestamptz', name: 'created_at' })
  createdAt: Date;
}

/** Who opened which prescription, how (privacy audit, plan step 07). */
@Entity('pharmacy_prescription_access_log')
@Index('IDX_pharmacy_rx_access_rx', ['prescriptionId', 'createdAt'])
export class PrescriptionAccessLogEntity {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column({ type: 'uuid', name: 'clinic_id' })
  clinicId: string;

  @Column({ type: 'uuid', name: 'prescription_id' })
  prescriptionId: string;

  @Column({ type: 'varchar', length: 10 })
  channel: DispenseChannel;

  @Column({ type: 'uuid', name: 'user_id' })
  userId: string;

  @CreateDateColumn({ type: 'timestamptz', name: 'created_at' })
  createdAt: Date;
}
