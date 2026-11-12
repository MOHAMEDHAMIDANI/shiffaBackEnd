import { Column, CreateDateColumn, Entity, Index, JoinColumn, ManyToOne, OneToMany, PrimaryGeneratedColumn } from 'typeorm';
import { BaseClinicScopedEntity } from 'src/common/base/base-clinic-scoped.entity';
import { decimalTransformer } from '../../common/decimal.transformer';
import { PharmacyProductEntity } from '../../products/entity/pharmacy-product.entity';
import { PharmacyLotEntity } from '../../products/entity/pharmacy-lot.entity';

export enum SaleType {
  COUNTER = 'COUNTER',
  PRESCRIPTION = 'PRESCRIPTION',
  RX_REQUEST = 'RX_REQUEST',
}

export enum SaleStatus {
  COMPLETED = 'COMPLETED',
  PARTIALLY_RETURNED = 'PARTIALLY_RETURNED',
  RETURNED = 'RETURNED',
  VOIDED = 'VOIDED',
}

export enum PaymentMethod {
  CASH = 'CASH',
  CARD = 'CARD',
  CHEQUE = 'CHEQUE',
  /** Payer share (CNAS…) — plan step 12 */
  CHIFA = 'CHIFA',
  /** Customer debt — plan step 13 */
  CREDIT = 'CREDIT',
  OTHER = 'OTHER',
}

/** Counter sale / prescription sale (plan step 06). All revenue lives here. */
@Entity('pharmacy_sale')
@Index('IDX_pharmacy_sale_clinic_date', ['clinicId', 'createdAt'])
export class PharmacySaleEntity extends BaseClinicScopedEntity {
  @Column({ type: 'varchar', length: 40 })
  number: string;

  @Column({ type: 'uuid', name: 'branch_id', nullable: true })
  branchId: string | null;

  @Index()
  @Column({ type: 'uuid', name: 'cash_session_id', nullable: true })
  cashSessionId: string | null;

  @Column({ type: 'uuid', name: 'sold_by_id' })
  soldById: string;

  @Column({ type: 'varchar', length: 15, default: SaleType.COUNTER })
  type: SaleType;

  @Column({ type: 'uuid', name: 'patient_id', nullable: true })
  patientId: string | null;

  @Column({ type: 'uuid', name: 'customer_account_id', nullable: true })
  customerAccountId: string | null;

  @Column({ type: 'varchar', length: 150, name: 'customer_name', nullable: true })
  customerName: string | null;

  @Column({ type: 'varchar', length: 30, name: 'customer_phone', nullable: true })
  customerPhone: string | null;

  @Column({ type: 'uuid', name: 'dispense_id', nullable: true })
  dispenseId: string | null;

  @Column({ type: 'uuid', name: 'patient_insurance_id', nullable: true })
  patientInsuranceId: string | null;

  /** Insurer of the payer share (copied from the insurance at sale time; drives bordereaux) */
  @Column({ type: 'uuid', name: 'chifa_organism_id', nullable: true })
  chifaOrganismId: string | null;

  @Column({ type: 'decimal', precision: 14, scale: 2, default: 0, transformer: decimalTransformer })
  subtotal: number;

  @Column({ type: 'decimal', precision: 14, scale: 2, name: 'discount_total', default: 0, transformer: decimalTransformer })
  discountTotal: number;

  @Column({ type: 'decimal', precision: 14, scale: 2, name: 'tva_total', default: 0, transformer: decimalTransformer })
  tvaTotal: number;

  @Column({ type: 'decimal', precision: 14, scale: 2, default: 0, transformer: decimalTransformer })
  total: number;

  /** What the customer pays (total − payer share) */
  @Column({ type: 'decimal', precision: 14, scale: 2, name: 'patient_total', default: 0, transformer: decimalTransformer })
  patientTotal: number;

  /** Insurer share (Chifa) */
  @Column({ type: 'decimal', precision: 14, scale: 2, name: 'payer_total', default: 0, transformer: decimalTransformer })
  payerTotal: number;

  @Column({ type: 'decimal', precision: 14, scale: 2, name: 'cost_total', default: 0, transformer: decimalTransformer })
  costTotal: number;

  @Column({ type: 'varchar', length: 20, default: SaleStatus.COMPLETED })
  status: SaleStatus;

  @Column({ type: 'varchar', length: 15, name: 'chifa_claim_status', default: 'NONE' })
  chifaClaimStatus: string;

  @Column({ type: 'varchar', length: 255, nullable: true })
  notes: string | null;

  @Column({ type: 'varchar', length: 255, name: 'void_reason', nullable: true })
  voidReason: string | null;

  @Column({ type: 'uuid', name: 'voided_by_id', nullable: true })
  voidedById: string | null;

  @Column({ type: 'timestamptz', name: 'voided_at', nullable: true })
  voidedAt: Date | null;

  @OneToMany(() => PharmacySaleItemEntity, (i) => i.sale, { cascade: true })
  items?: PharmacySaleItemEntity[];

  @OneToMany(() => PharmacySalePaymentEntity, (p) => p.sale, { cascade: true })
  payments?: PharmacySalePaymentEntity[];
}

/** One line per lot actually taken (a FEFO allocation can span lots). */
@Entity('pharmacy_sale_item')
export class PharmacySaleItemEntity {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Index()
  @Column({ type: 'uuid', name: 'sale_id' })
  saleId: string;

  @ManyToOne(() => PharmacySaleEntity, (s) => s.items, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'sale_id' })
  sale?: PharmacySaleEntity;

  @Column({ type: 'uuid', name: 'product_id' })
  productId: string;

  @ManyToOne(() => PharmacyProductEntity)
  @JoinColumn({ name: 'product_id' })
  product?: PharmacyProductEntity;

  @Column({ type: 'uuid', name: 'lot_id' })
  lotId: string;

  @ManyToOne(() => PharmacyLotEntity)
  @JoinColumn({ name: 'lot_id' })
  lot?: PharmacyLotEntity;

  @Column({ type: 'varchar', length: 255, name: 'product_name' })
  productName: string;

  @Column({ type: 'int' })
  qty: number;

  @Column({ type: 'decimal', precision: 12, scale: 2, name: 'unit_price', transformer: decimalTransformer })
  unitPrice: number;

  @Column({ type: 'decimal', precision: 5, scale: 2, name: 'discount_rate', default: 0, transformer: decimalTransformer })
  discountRate: number;

  @Column({ type: 'decimal', precision: 14, scale: 2, name: 'discount_amount', default: 0, transformer: decimalTransformer })
  discountAmount: number;

  @Column({ type: 'decimal', precision: 5, scale: 2, name: 'tva_rate', default: 0, transformer: decimalTransformer })
  tvaRate: number;

  @Column({ type: 'decimal', precision: 14, scale: 2, name: 'line_total', transformer: decimalTransformer })
  lineTotal: number;

  @Column({ type: 'decimal', precision: 12, scale: 4, name: 'unit_cost', default: 0, transformer: decimalTransformer })
  unitCost: number;

  @Column({ type: 'decimal', precision: 14, scale: 2, name: 'patient_share', default: 0, transformer: decimalTransformer })
  patientShare: number;

  @Column({ type: 'decimal', precision: 14, scale: 2, name: 'payer_share', default: 0, transformer: decimalTransformer })
  payerShare: number;

  /** Chifa: per-unit reimbursement base (TR or PPA [+ SHP]) */
  @Column({ type: 'decimal', precision: 12, scale: 2, name: 'reimbursement_base', nullable: true, transformer: decimalTransformer })
  reimbursementBase: number | null;

  /** Chifa: rate applied (0, 80, 100…) */
  @Column({ type: 'int', name: 'rate_applied', nullable: true })
  rateApplied: number | null;

  @Column({ type: 'int', name: 'qty_returned', default: 0 })
  qtyReturned: number;

  @Column({ type: 'uuid', name: 'prescription_item_id', nullable: true })
  prescriptionItemId: string | null;
}

@Entity('pharmacy_sale_payment')
export class PharmacySalePaymentEntity {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Index()
  @Column({ type: 'uuid', name: 'sale_id' })
  saleId: string;

  @ManyToOne(() => PharmacySaleEntity, (s) => s.payments, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'sale_id' })
  sale?: PharmacySaleEntity;

  @Column({ type: 'varchar', length: 10 })
  method: PaymentMethod;

  @Column({ type: 'decimal', precision: 14, scale: 2, transformer: decimalTransformer })
  amount: number;

  @Column({ type: 'varchar', length: 100, nullable: true })
  reference: string | null;

  @Column({ type: 'decimal', precision: 14, scale: 2, nullable: true, transformer: decimalTransformer })
  tendered: number | null;

  @Column({ type: 'decimal', precision: 14, scale: 2, name: 'change_given', nullable: true, transformer: decimalTransformer })
  changeGiven: number | null;
}

/** Parked cart (F8): no stock impact until resumed and paid. */
@Entity('pharmacy_held_sale')
export class HeldSaleEntity {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column({ type: 'uuid', name: 'clinic_id' })
  clinicId: string;

  @Column({ type: 'uuid', name: 'user_id' })
  userId: string;

  @Column({ type: 'varchar', length: 100, nullable: true })
  label: string | null;

  @Column({ type: 'jsonb' })
  cart: Record<string, unknown>;

  @CreateDateColumn({ type: 'timestamptz', name: 'created_at' })
  createdAt: Date;
}

export enum RefundMethod {
  CASH = 'CASH',
  /** Reduce the customer's debt — plan step 13 */
  REDUCE_DEBT = 'REDUCE_DEBT',
}

/** Retour client (plan step 06). */
@Entity('pharmacy_customer_return')
export class CustomerReturnEntity extends BaseClinicScopedEntity {
  @Column({ type: 'varchar', length: 40 })
  number: string;

  @Index()
  @Column({ type: 'uuid', name: 'sale_id' })
  saleId: string;

  @ManyToOne(() => PharmacySaleEntity)
  @JoinColumn({ name: 'sale_id' })
  sale?: PharmacySaleEntity;

  @Column({ type: 'uuid', name: 'cash_session_id', nullable: true })
  cashSessionId: string | null;

  @Column({ type: 'varchar', length: 255 })
  reason: string;

  @Column({ type: 'varchar', length: 15, name: 'refund_method', default: RefundMethod.CASH })
  refundMethod: RefundMethod;

  @Column({ type: 'decimal', precision: 14, scale: 2, default: 0, transformer: decimalTransformer })
  total: number;

  @OneToMany(() => CustomerReturnItemEntity, (i) => i.customerReturn, { cascade: true })
  items?: CustomerReturnItemEntity[];
}

@Entity('pharmacy_customer_return_item')
export class CustomerReturnItemEntity {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Index()
  @Column({ type: 'uuid', name: 'return_id' })
  returnId: string;

  @ManyToOne(() => CustomerReturnEntity, (r) => r.items, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'return_id' })
  customerReturn?: CustomerReturnEntity;

  @Column({ type: 'uuid', name: 'sale_item_id' })
  saleItemId: string;

  @Column({ type: 'uuid', name: 'product_id' })
  productId: string;

  @Column({ type: 'varchar', length: 255, name: 'product_name' })
  productName: string;

  @Column({ type: 'uuid', name: 'lot_id' })
  lotId: string;

  @Column({ type: 'int' })
  qty: number;

  /** Put back in stock (false = destroyed / unsellable) */
  @Column({ type: 'boolean', default: true })
  restock: boolean;

  @Column({ type: 'decimal', precision: 14, scale: 2, transformer: decimalTransformer })
  amount: number;
}
