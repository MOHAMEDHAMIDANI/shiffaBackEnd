import { Column, CreateDateColumn, Entity, Index, JoinColumn, ManyToOne, OneToMany, PrimaryGeneratedColumn, Unique, UpdateDateColumn } from 'typeorm';
import { decimalTransformer } from '../../common/decimal.transformer';

/** Insurers (CNAS, CASNOS…). Seeded by the migration, shared by every pharmacy. */
@Entity('pharmacy_insurance_organism')
export class InsuranceOrganismEntity {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column({ type: 'varchar', length: 30, unique: true })
  code: string;

  @Column({ type: 'varchar', length: 150 })
  name: string;

  @Column({ type: 'boolean', name: 'is_active', default: true })
  isActive: boolean;

  /** WEEKLY | BIWEEKLY | MONTHLY */
  @Column({ type: 'varchar', length: 10, name: 'submission_period', default: 'MONTHLY' })
  submissionPeriod: string;

  @Column({ type: 'int', name: 'default_rate', default: 80 })
  defaultRate: number;
}

export enum BeneficiaryType {
  ASSURE = 'ASSURE',
  CONJOINT = 'CONJOINT',
  ENFANT = 'ENFANT',
  ASCENDANT = 'ASCENDANT',
}

/** An insured person known to this pharmacy (plan step 12 §1). */
@Entity('pharmacy_patient_insurance')
@Index('IDX_pharmacy_patient_insurance_number', ['clinicId', 'insuredNumber'])
export class PatientInsuranceEntity {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column({ type: 'uuid', name: 'clinic_id' })
  clinicId: string;

  /** Shiffa patient, when known */
  @Column({ type: 'uuid', name: 'patient_id', nullable: true })
  patientId: string | null;

  /** Beneficiary (the person who gets the medication) */
  @Column({ type: 'varchar', length: 150, name: 'beneficiary_name' })
  beneficiaryName: string;

  @Column({ type: 'varchar', length: 12, name: 'beneficiary_type', default: BeneficiaryType.ASSURE })
  beneficiaryType: BeneficiaryType;

  /** Insured person, when the beneficiary is a family member */
  @Column({ type: 'varchar', length: 150, name: 'insured_name', nullable: true })
  insuredName: string | null;

  @Column({ type: 'uuid', name: 'organism_id' })
  organismId: string;

  @ManyToOne(() => InsuranceOrganismEntity)
  @JoinColumn({ name: 'organism_id' })
  organism?: InsuranceOrganismEntity;

  /** N° d'immatriculation */
  @Column({ type: 'varchar', length: 30, name: 'insured_number' })
  insuredNumber: string;

  /** N° carte Chifa */
  @Column({ type: 'varchar', length: 30, name: 'card_number', nullable: true })
  cardNumber: string | null;

  @Column({ type: 'int', name: 'default_rate', default: 80 })
  defaultRate: number;

  /** Chronic disease (ALD): 100% on the related medications */
  @Column({ type: 'boolean', name: 'is_chronic', default: false })
  isChronic: boolean;

  @Column({ type: 'text', name: 'chronic_conditions', array: true, default: () => "'{}'" })
  chronicConditions: string[];

  @Column({ type: 'date', name: 'valid_until', nullable: true })
  validUntil: string | null;

  @Column({ type: 'varchar', length: 30, nullable: true })
  phone: string | null;

  @Column({ type: 'varchar', length: 255, nullable: true })
  notes: string | null;

  @Column({ type: 'boolean', name: 'is_active', default: true })
  isActive: boolean;

  @CreateDateColumn({ type: 'timestamptz', name: 'created_at' })
  createdAt: Date;

  @UpdateDateColumn({ type: 'timestamptz', name: 'updated_at' })
  updatedAt: Date;
}

export enum ChifaClaimStatus {
  DRAFT = 'DRAFT',
  SUBMITTED = 'SUBMITTED',
  PARTIALLY_PAID = 'PARTIALLY_PAID',
  PAID = 'PAID',
  REJECTED = 'REJECTED',
  CLOSED = 'CLOSED',
}

/** Sale-side status (pharmacy_sale.chifa_claim_status). */
export enum SaleClaimStatus {
  NONE = 'NONE',
  UNCLAIMED = 'UNCLAIMED',
  IN_CLAIM = 'IN_CLAIM',
  PAID = 'PAID',
  REJECTED = 'REJECTED',
  WRITTEN_OFF = 'WRITTEN_OFF',
}

export enum ClaimLineStatus {
  PENDING = 'PENDING',
  PAID = 'PAID',
  REJECTED = 'REJECTED',
  /** Rejected, corrected and put back in the next bordereau */
  RECLAIMED = 'RECLAIMED',
  /** Rejected and given up (loss, or moved to the patient's credit in S7) */
  WRITTEN_OFF = 'WRITTEN_OFF',
}

export enum ClaimRejectionReason {
  CARTE_INVALIDE = 'CARTE_INVALIDE',
  DROITS_EXPIRES = 'DROITS_EXPIRES',
  MEDICAMENT_NON_REMBOURSABLE = 'MEDICAMENT_NON_REMBOURSABLE',
  ORDONNANCE_NON_CONFORME = 'ORDONNANCE_NON_CONFORME',
  DEPASSEMENT_TR = 'DEPASSEMENT_TR',
  AUTRE = 'AUTRE',
}

/** Bordereau: a batch of insurer shares claimed for a period. */
@Entity('pharmacy_chifa_claim')
@Unique('UQ_pharmacy_chifa_claim_number', ['clinicId', 'number'])
@Index('IDX_pharmacy_chifa_claim_clinic_status', ['clinicId', 'status'])
export class ChifaClaimEntity {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column({ type: 'uuid', name: 'clinic_id' })
  clinicId: string;

  @Column({ type: 'varchar', length: 40 })
  number: string;

  @Column({ type: 'uuid', name: 'organism_id' })
  organismId: string;

  @ManyToOne(() => InsuranceOrganismEntity)
  @JoinColumn({ name: 'organism_id' })
  organism?: InsuranceOrganismEntity;

  @Column({ type: 'date', name: 'period_start' })
  periodStart: string;

  @Column({ type: 'date', name: 'period_end' })
  periodEnd: string;

  @Column({ type: 'varchar', length: 15, default: ChifaClaimStatus.DRAFT })
  status: ChifaClaimStatus;

  @Column({ type: 'int', name: 'line_count', default: 0 })
  lineCount: number;

  @Column({ type: 'decimal', precision: 14, scale: 2, name: 'total_claimed', default: 0, transformer: decimalTransformer })
  totalClaimed: number;

  @Column({ type: 'decimal', precision: 14, scale: 2, name: 'total_paid', default: 0, transformer: decimalTransformer })
  totalPaid: number;

  @Column({ type: 'decimal', precision: 14, scale: 2, name: 'total_rejected', default: 0, transformer: decimalTransformer })
  totalRejected: number;

  @Column({ type: 'timestamptz', name: 'submitted_at', nullable: true })
  submittedAt: Date | null;

  @Column({ type: 'date', name: 'paid_at', nullable: true })
  paidAt: string | null;

  @Column({ type: 'varchar', length: 100, name: 'payment_reference', nullable: true })
  paymentReference: string | null;

  @Column({ type: 'varchar', length: 500, nullable: true })
  notes: string | null;

  @Column({ type: 'uuid', name: 'created_by_id', nullable: true })
  createdById: string | null;

  @OneToMany(() => ChifaClaimLineEntity, (l) => l.claim)
  lines?: ChifaClaimLineEntity[];

  @CreateDateColumn({ type: 'timestamptz', name: 'created_at' })
  createdAt: Date;

  @UpdateDateColumn({ type: 'timestamptz', name: 'updated_at' })
  updatedAt: Date;
}

@Entity('pharmacy_chifa_claim_line')
@Index('IDX_pharmacy_chifa_claim_line_claim', ['claimId'])
@Index('IDX_pharmacy_chifa_claim_line_sale', ['saleId'])
export class ChifaClaimLineEntity {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column({ type: 'uuid', name: 'claim_id' })
  claimId: string;

  @ManyToOne(() => ChifaClaimEntity, (c) => c.lines, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'claim_id' })
  claim?: ChifaClaimEntity;

  @Column({ type: 'uuid', name: 'clinic_id' })
  clinicId: string;

  @Column({ type: 'uuid', name: 'sale_id' })
  saleId: string;

  @Column({ type: 'varchar', length: 40, name: 'sale_number' })
  saleNumber: string;

  @Column({ type: 'timestamptz', name: 'sale_date' })
  saleDate: Date;

  @Column({ type: 'varchar', length: 40, name: 'prescription_number', nullable: true })
  prescriptionNumber: string | null;

  @Column({ type: 'varchar', length: 30, name: 'insured_number' })
  insuredNumber: string;

  @Column({ type: 'varchar', length: 30, name: 'card_number', nullable: true })
  cardNumber: string | null;

  @Column({ type: 'varchar', length: 150, name: 'beneficiary_name' })
  beneficiaryName: string;

  @Column({ type: 'varchar', length: 12, name: 'beneficiary_type' })
  beneficiaryType: string;

  @Column({ type: 'decimal', precision: 14, scale: 2, name: 'sale_total', default: 0, transformer: decimalTransformer })
  saleTotal: number;

  @Column({ type: 'decimal', precision: 14, scale: 2, name: 'amount_claimed', transformer: decimalTransformer })
  amountClaimed: number;

  @Column({ type: 'decimal', precision: 14, scale: 2, name: 'amount_paid', default: 0, transformer: decimalTransformer })
  amountPaid: number;

  @Column({ type: 'varchar', length: 12, default: ClaimLineStatus.PENDING })
  status: ClaimLineStatus;

  @Column({ type: 'varchar', length: 30, name: 'rejection_reason', nullable: true })
  rejectionReason: ClaimRejectionReason | null;

  @Column({ type: 'varchar', length: 255, name: 'rejection_text', nullable: true })
  rejectionText: string | null;
}
