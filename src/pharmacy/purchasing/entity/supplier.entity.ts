import { Column, CreateDateColumn, Entity, Index, PrimaryGeneratedColumn } from 'typeorm';
import { BaseClinicScopedEntity } from 'src/common/base/base-clinic-scoped.entity';
import { decimalTransformer } from '../../common/decimal.transformer';

export enum SupplierType {
  WHOLESALER = 'WHOLESALER',
  LABORATORY = 'LABORATORY',
  OTHER = 'OTHER',
}

/** Supplier / wholesaler with Algerian fiscal identifiers (plan step 04). */
@Entity('pharmacy_supplier')
@Index('IDX_pharmacy_supplier_clinic_name', ['clinicId', 'name'])
export class PharmacySupplierEntity extends BaseClinicScopedEntity {
  @Column({ type: 'varchar', length: 200 })
  name: string;

  @Column({ type: 'varchar', length: 15, default: SupplierType.WHOLESALER })
  type: SupplierType;

  @Column({ type: 'varchar', length: 150, name: 'contact_name', nullable: true })
  contactName: string | null;

  @Column({ type: 'varchar', length: 30, nullable: true })
  phone: string | null;

  @Column({ type: 'varchar', length: 30, nullable: true })
  phone2: string | null;

  @Column({ type: 'varchar', length: 150, nullable: true })
  email: string | null;

  @Column({ type: 'varchar', length: 255, nullable: true })
  address: string | null;

  @Column({ type: 'varchar', length: 100, nullable: true })
  wilaya: string | null;

  @Column({ type: 'varchar', length: 100, nullable: true })
  commune: string | null;

  /** Numéro d'Identification Fiscale */
  @Column({ type: 'varchar', length: 30, nullable: true })
  nif: string | null;

  /** Registre de Commerce */
  @Column({ type: 'varchar', length: 30, nullable: true })
  rc: string | null;

  /** Numéro d'Identification Statistique */
  @Column({ type: 'varchar', length: 30, nullable: true })
  nis: string | null;

  /** Article d'imposition */
  @Column({ type: 'varchar', length: 30, nullable: true })
  art: string | null;

  @Column({ type: 'varchar', length: 40, nullable: true })
  rib: string | null;

  @Column({ type: 'int', name: 'payment_terms_days', default: 30 })
  paymentTermsDays: number;

  @Column({ type: 'decimal', precision: 14, scale: 2, name: 'credit_limit', nullable: true, transformer: decimalTransformer })
  creditLimit: number | null;

  /** What the pharmacy owes this supplier. Maintained by SupplierLedgerService only. */
  @Column({ type: 'decimal', precision: 14, scale: 2, default: 0, transformer: decimalTransformer })
  balance: number;

  @Column({ type: 'boolean', name: 'is_active', default: true })
  isActive: boolean;

  @Column({ type: 'text', nullable: true })
  notes: string | null;

  @Index()
  @Column({ type: 'varchar', length: 100, name: 'legacy_code', nullable: true })
  legacyCode: string | null;
}

export enum SupplierLedgerType {
  INVOICE = 'INVOICE',
  PAYMENT = 'PAYMENT',
  CREDIT_NOTE = 'CREDIT_NOTE',
  ADJUSTMENT = 'ADJUSTMENT',
  OPENING_BALANCE = 'OPENING_BALANCE',
}

export enum SupplierPaymentMethod {
  CASH = 'CASH',
  CHEQUE = 'CHEQUE',
  TRANSFER = 'TRANSFER',
  OTHER = 'OTHER',
}

/** Append-only supplier account: + we owe more / − we owe less. */
@Entity('pharmacy_supplier_ledger')
@Index('IDX_pharmacy_supplier_ledger_supplier', ['supplierId', 'createdAt'])
export class SupplierLedgerEntryEntity {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column({ type: 'uuid', name: 'clinic_id' })
  clinicId: string;

  @Column({ type: 'uuid', name: 'supplier_id' })
  supplierId: string;

  @Column({ type: 'varchar', length: 20 })
  type: SupplierLedgerType;

  @Column({ type: 'decimal', precision: 14, scale: 2, transformer: decimalTransformer })
  amount: number;

  @Column({ type: 'decimal', precision: 14, scale: 2, name: 'running_balance', transformer: decimalTransformer })
  runningBalance: number;

  @Column({ type: 'varchar', length: 10, nullable: true })
  method: SupplierPaymentMethod | null;

  @Column({ type: 'varchar', length: 100, nullable: true })
  reference: string | null;

  @Column({ type: 'date', name: 'entry_date' })
  entryDate: string;

  @Column({ type: 'varchar', length: 25, name: 'source_type', nullable: true })
  sourceType: string | null;

  @Column({ type: 'uuid', name: 'source_id', nullable: true })
  sourceId: string | null;

  @Column({ type: 'varchar', length: 40, name: 'source_number', nullable: true })
  sourceNumber: string | null;

  @Column({ type: 'varchar', length: 255, nullable: true })
  note: string | null;

  @Column({ type: 'uuid', name: 'user_id', nullable: true })
  userId: string | null;

  @CreateDateColumn({ type: 'timestamptz', name: 'created_at' })
  createdAt: Date;
}
