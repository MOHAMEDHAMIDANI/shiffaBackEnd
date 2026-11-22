import {
  Column,
  Entity,
  Index,
  OneToMany,
  ManyToOne,
  JoinColumn,
} from 'typeorm';
import { BaseClinicScopedEntity } from 'src/common/base/base-clinic-scoped.entity';
import { invoice_status, TaxType } from 'src/common/enum/all.enum';
import { InvoiceItemEntity } from './invoice_item.entity';
import { PatientEntity } from 'src/patient/entity/patient.entity';
import { DoctorEntity } from 'src/doctor/entity/doctor.entity';
import { ClinicEntity } from 'src/clinic/entity/clinic.entity';

@Entity('billing_invoice')
@Index(['clinicId', 'patientId'])
@Index('IDX_billing_invoice_clinic_number', ['clinicId', 'invoiceNumber'], {
  unique: true,
  where: '"invoice_number" IS NOT NULL',
})
export class InvoiceEntity extends BaseClinicScopedEntity {
  @Index()
  @Column({ type: 'uuid', name: 'patient_id', nullable: true })
  patientId: string | null;

  /** Free-text patient name for walk-in patients not registered in the system. */
  @Column({
    type: 'varchar',
    length: 200,
    name: 'patient_name',
    nullable: true,
  })
  patientName: string | null;

  @ManyToOne(() => PatientEntity, { nullable: true })
  @JoinColumn({ name: 'patient_id' })
  patient: PatientEntity | null;

  @Column({ type: 'uuid', name: 'visit_id', nullable: true })
  visitId: string | null;

  @Index()
  @Column({ type: 'uuid', name: 'order_id', nullable: true, unique: true })
  orderId: string | null; // RIS idempotency anchor — one invoice per ancillary order

  @Column({ type: 'uuid', name: 'branch_id', nullable: true })
  branchId: string | null;

  @Column({ type: 'uuid', name: 'corporate_account_id', nullable: true })
  corporateAccountId: string | null;

  @Column({ type: 'uuid', name: 'patient_insurance_id', nullable: true })
  patientInsuranceId: string | null;

  /** Radiology: third-party payer owing `insuranceCoverage` (billing_convention). */
  @Column({ type: 'uuid', name: 'convention_id', nullable: true })
  conventionId: string | null;

  @Index()
  @Column({ type: 'uuid', name: 'doctor_id', nullable: true })
  doctorId: string | null;

  @ManyToOne(() => DoctorEntity)
  @JoinColumn({ name: 'doctor_id' })
  doctor: DoctorEntity;

  // We map the inherited clinicId to the actual ClinicEntity if needed natively
  @ManyToOne(() => ClinicEntity)
  @JoinColumn({ name: 'clinic_id' })
  clinic: ClinicEntity;

  @Index()
  @Column({ type: 'enum', enum: invoice_status, default: invoice_status.DRAFT })
  status: invoice_status;

  @Column({
    type: 'varchar',
    length: 50,
    name: 'invoice_number',
    nullable: true,
  })
  invoiceNumber: string | null;

  @Column({
    type: 'decimal',
    precision: 10,
    scale: 2,
    name: 'subtotal',
    default: 0,
  })
  subtotal: number;

  @Column({
    type: 'decimal',
    precision: 5,
    scale: 2,
    name: 'discount_pct',
    default: 0,
  })
  discountPct: number;

  /** Flat discount amount in addition to percentage */
  @Column({
    type: 'decimal',
    precision: 10,
    scale: 2,
    name: 'discount_amount',
    default: 0,
  })
  discountAmount: number;

  /** Tax handling */
  @Column({ type: 'enum', enum: TaxType, default: TaxType.VAT })
  taxType: TaxType;

  @Column({
    type: 'decimal',
    precision: 5,
    scale: 2,
    name: 'tax_rate',
    default: 0,
  })
  taxRate: number;

  @Column({
    type: 'decimal',
    precision: 10,
    scale: 2,
    name: 'tax_amount',
    default: 0,
  })
  taxAmount: number;

  @Column({ type: 'boolean', name: 'is_tax_exempt', default: false })
  isTaxExempt: boolean;

  /** Insurance coverage amount */
  @Column({
    type: 'decimal',
    precision: 10,
    scale: 2,
    name: 'insurance_coverage',
    default: 0,
  })
  insuranceCoverage: number;

  /** Total after discounts + tax + insurance */
  @Column({
    type: 'decimal',
    precision: 10,
    scale: 2,
    name: 'total_amount',
    default: 0,
  })
  totalAmount: number;

  @Column({
    type: 'decimal',
    precision: 10,
    scale: 2,
    name: 'paid_amount',
    default: 0,
  })
  paidAmount: number;

  @Column({ type: 'varchar', length: 10, default: 'DZD' })
  currency: string;

  /** Invoice Terms & Due Date */
  @Column({ type: 'uuid', name: 'invoice_terms_id', nullable: true })
  invoiceTermsId: string | null;

  @Column({ type: 'int', name: 'due_days', default: 30 })
  dueDays: number;

  @Column({ type: 'timestamptz', name: 'due_date', nullable: true })
  dueDate: Date | null;

  @Column({ type: 'timestamptz', name: 'finalized_at', nullable: true })
  finalizedAt: Date | null;

  /**
   * Legacy: PDFs are now rendered on demand and not stored. Non-null only for
   * a copy saved by an older version — removed on next download / by the
   * file re-key job.
   */
  @Column({ type: 'text', name: 'pdf_url', nullable: true })
  pdfUrl: string | null;

  /** Cancellation */
  @Column({ type: 'text', name: 'cancellation_reason', nullable: true })
  cancellationReason: string | null;

  @Column({ type: 'text', nullable: true })
  notes: string | null;

  /** Late Fee Tracking */
  @Column({
    type: 'decimal',
    precision: 10,
    scale: 2,
    name: 'late_fee_amount',
    default: 0,
  })
  lateFeeAmount: number;

  @OneToMany(() => InvoiceItemEntity, (item) => item.invoice, {
    cascade: true,
    eager: false,
  })
  items: InvoiceItemEntity[];
}
