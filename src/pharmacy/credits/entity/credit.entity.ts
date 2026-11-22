import { Column, CreateDateColumn, Entity, Index, PrimaryGeneratedColumn, UpdateDateColumn } from 'typeorm';
import { decimalTransformer } from '../../common/decimal.transformer';

export enum CustomerAccountStatus {
  ACTIVE = 'ACTIVE',
  BLOCKED = 'BLOCKED',
}

/** A customer allowed to "pay later" (carnet de crédit) — plan step 13. */
@Entity('pharmacy_customer_account')
@Index('IDX_pharmacy_customer_account_clinic', ['clinicId', 'status'])
export class CustomerAccountEntity {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column({ type: 'uuid', name: 'clinic_id' })
  clinicId: string;

  /** Shiffa patient (lets the patient see their balance) */
  @Column({ type: 'uuid', name: 'patient_id', nullable: true })
  patientId: string | null;

  @Column({ type: 'uuid', name: 'user_id', nullable: true })
  userId: string | null;

  @Column({ type: 'varchar', length: 150 })
  name: string;

  @Column({ type: 'varchar', length: 30, nullable: true })
  phone: string | null;

  @Column({ type: 'varchar', length: 255, nullable: true })
  address: string | null;

  @Column({ type: 'varchar', length: 40, name: 'national_id', nullable: true })
  nationalId: string | null;

  @Column({ type: 'decimal', precision: 14, scale: 2, name: 'credit_limit', transformer: decimalTransformer })
  creditLimit: number;

  /** What the customer owes (denormalized from the ledger) */
  @Column({ type: 'decimal', precision: 14, scale: 2, default: 0, transformer: decimalTransformer })
  balance: number;

  @Column({ type: 'varchar', length: 10, default: CustomerAccountStatus.ACTIVE })
  status: CustomerAccountStatus;

  @Column({ type: 'varchar', length: 500, nullable: true })
  notes: string | null;

  /** Code in the previous software (imports update instead of duplicating) */
  @Column({ type: 'varchar', length: 60, name: 'legacy_code', nullable: true })
  legacyCode: string | null;

  @Column({ type: 'timestamptz', name: 'last_purchase_at', nullable: true })
  lastPurchaseAt: Date | null;

  @Column({ type: 'timestamptz', name: 'last_payment_at', nullable: true })
  lastPaymentAt: Date | null;

  /** Last automatic SMS reminder (CreditReminderScheduler) */
  @Column({ type: 'timestamptz', name: 'last_sms_reminder_at', nullable: true })
  lastSmsReminderAt: Date | null;

  @CreateDateColumn({ type: 'timestamptz', name: 'created_at' })
  createdAt: Date;

  @UpdateDateColumn({ type: 'timestamptz', name: 'updated_at' })
  updatedAt: Date;
}

export enum CreditEntryType {
  DEBIT_SALE = 'DEBIT_SALE',
  CREDIT_PAYMENT = 'CREDIT_PAYMENT',
  CREDIT_RETURN = 'CREDIT_RETURN',
  ADJUSTMENT = 'ADJUSTMENT',
  OPENING_BALANCE = 'OPENING_BALANCE',
  WRITE_OFF = 'WRITE_OFF',
}

/** Append-only ledger of a customer account (+ owes more / − owes less). */
@Entity('pharmacy_credit_entry')
@Index('IDX_pharmacy_credit_entry_account', ['accountId', 'createdAt'])
export class CreditLedgerEntryEntity {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column({ type: 'uuid', name: 'clinic_id' })
  clinicId: string;

  @Column({ type: 'uuid', name: 'account_id' })
  accountId: string;

  @Column({ type: 'varchar', length: 20 })
  type: CreditEntryType;

  @Column({ type: 'decimal', precision: 14, scale: 2, transformer: decimalTransformer })
  amount: number;

  @Column({ type: 'decimal', precision: 14, scale: 2, name: 'running_balance', transformer: decimalTransformer })
  runningBalance: number;

  @Column({ type: 'uuid', name: 'sale_id', nullable: true })
  saleId: string | null;

  @Column({ type: 'varchar', length: 40, name: 'sale_number', nullable: true })
  saleNumber: string | null;

  @Column({ type: 'uuid', name: 'return_id', nullable: true })
  returnId: string | null;

  @Column({ type: 'varchar', length: 10, name: 'payment_method', nullable: true })
  paymentMethod: string | null;

  @Column({ type: 'uuid', name: 'cash_session_id', nullable: true })
  cashSessionId: string | null;

  @Column({ type: 'varchar', length: 100, nullable: true })
  reference: string | null;

  @Column({ type: 'varchar', length: 255, nullable: true })
  note: string | null;

  @Column({ type: 'uuid', name: 'user_id', nullable: true })
  userId: string | null;

  @CreateDateColumn({ type: 'timestamptz', name: 'created_at' })
  createdAt: Date;
}
