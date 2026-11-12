import { Column, CreateDateColumn, Entity, Index, PrimaryGeneratedColumn } from 'typeorm';
import { decimalTransformer } from '../../common/decimal.transformer';

export enum MovementType {
  RECEIPT = 'RECEIPT',
  SALE = 'SALE',
  DISPENSE = 'DISPENSE',
  CUSTOMER_RETURN = 'CUSTOMER_RETURN',
  SUPPLIER_RETURN = 'SUPPLIER_RETURN',
  ADJUSTMENT_IN = 'ADJUSTMENT_IN',
  ADJUSTMENT_OUT = 'ADJUSTMENT_OUT',
  BREAKAGE = 'BREAKAGE',
  WRITE_OFF_EXPIRED = 'WRITE_OFF_EXPIRED',
  INVENTORY_GAIN = 'INVENTORY_GAIN',
  INVENTORY_LOSS = 'INVENTORY_LOSS',
  OPENING_BALANCE = 'OPENING_BALANCE',
  TRANSFER_IN = 'TRANSFER_IN',
  TRANSFER_OUT = 'TRANSFER_OUT',
  /** Changes reservedQty, not quantity */
  RESERVATION = 'RESERVATION',
  RELEASE = 'RELEASE',
  /** Audit-only (qtyDelta 0): batch / expiry / PPA / status correction on a lot */
  LOT_CORRECTION = 'LOT_CORRECTION',
}

export enum MovementSourceType {
  PURCHASE_RECEIPT = 'PURCHASE_RECEIPT',
  SALE = 'SALE',
  DISPENSE = 'DISPENSE',
  CUSTOMER_RETURN = 'CUSTOMER_RETURN',
  SUPPLIER_RETURN = 'SUPPLIER_RETURN',
  INVENTORY = 'INVENTORY',
  MANUAL = 'MANUAL',
  IMPORT = 'IMPORT',
  LEGACY_MIGRATION = 'LEGACY_MIGRATION',
  RX_REQUEST = 'RX_REQUEST',
  TRANSFER = 'TRANSFER',
}

/** Movement types that require a written reason. */
export const REASON_REQUIRED: MovementType[] = [
  MovementType.ADJUSTMENT_IN,
  MovementType.ADJUSTMENT_OUT,
  MovementType.BREAKAGE,
  MovementType.WRITE_OFF_EXPIRED,
];

/**
 * Append-only stock ledger (XpertPharm plan step 03). Rows are never updated
 * or deleted (enforced by a trigger in the migration).
 */
@Entity('pharmacy_stock_movement')
@Index('IDX_pharmacy_movement_clinic_date', ['clinicId', 'createdAt'])
@Index('IDX_pharmacy_movement_product_date', ['productId', 'createdAt'])
@Index('IDX_pharmacy_movement_source', ['sourceType', 'sourceId'])
export class PharmacyStockMovementEntity {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column({ type: 'uuid', name: 'clinic_id' })
  clinicId: string;

  @Column({ type: 'uuid', name: 'branch_id', nullable: true })
  branchId: string | null;

  @Column({ type: 'uuid', name: 'product_id' })
  productId: string;

  @Index()
  @Column({ type: 'uuid', name: 'lot_id' })
  lotId: string;

  @Column({ type: 'varchar', length: 25 })
  type: MovementType;

  /** + in / − out (for RESERVATION / RELEASE: change of reservedQty) */
  @Column({ type: 'int', name: 'qty_delta' })
  qtyDelta: number;

  @Column({ type: 'int', name: 'qty_before' })
  qtyBefore: number;

  @Column({ type: 'int', name: 'qty_after' })
  qtyAfter: number;

  @Column({ type: 'decimal', precision: 12, scale: 4, name: 'unit_cost', default: 0, transformer: decimalTransformer })
  unitCost: number;

  @Column({ type: 'decimal', precision: 12, scale: 2, name: 'unit_price', nullable: true, transformer: decimalTransformer })
  unitPrice: number | null;

  @Column({ type: 'varchar', length: 25, name: 'source_type' })
  sourceType: MovementSourceType;

  @Column({ type: 'uuid', name: 'source_id', nullable: true })
  sourceId: string | null;

  @Column({ type: 'varchar', length: 40, name: 'source_number', nullable: true })
  sourceNumber: string | null;

  @Column({ type: 'uuid', name: 'user_id', nullable: true })
  userId: string | null;

  @Column({ type: 'varchar', length: 255, nullable: true })
  reason: string | null;

  @CreateDateColumn({ type: 'timestamptz', name: 'created_at' })
  createdAt: Date;
}
