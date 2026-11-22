import { Column, CreateDateColumn, Entity, Index, PrimaryGeneratedColumn, Unique, UpdateDateColumn } from 'typeorm';
import { decimalTransformer } from '../../common/decimal.transformer';

export enum InventoryType {
  FULL = 'FULL',
  PARTIAL_LOCATION = 'PARTIAL_LOCATION',
  PARTIAL_FAMILY = 'PARTIAL_FAMILY',
  PARTIAL_PRODUCTS = 'PARTIAL_PRODUCTS',
  PSYCHOTROPES = 'PSYCHOTROPES',
}

export enum InventoryStatus {
  DRAFT = 'DRAFT',
  COUNTING = 'COUNTING',
  REVIEW = 'REVIEW',
  VALIDATED = 'VALIDATED',
  CANCELLED = 'CANCELLED',
}

export enum FreezeMode {
  /** Sales of in-scope products are refused until validation */
  BLOCK_SALES = 'BLOCK_SALES',
  /** Sales continue; movements after the snapshot are taken into account */
  ALLOW_SALES_WITH_DELTA = 'ALLOW_SALES_WITH_DELTA',
}

export interface InventoryScope {
  locations?: string[];
  families?: string[];
  productIds?: string[];
}

/** A stock count (plan step 14). */
@Entity('pharmacy_inventory_session')
@Unique('UQ_pharmacy_inventory_session_number', ['clinicId', 'number'])
@Index('IDX_pharmacy_inventory_session_clinic_status', ['clinicId', 'status'])
export class InventorySessionEntity {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column({ type: 'uuid', name: 'clinic_id' })
  clinicId: string;

  /** Branch being counted (branch scoping) */
  @Column({ type: 'uuid', name: 'branch_id', nullable: true })
  branchId: string | null;

  @Column({ type: 'varchar', length: 40 })
  number: string;

  @Column({ type: 'varchar', length: 20 })
  type: InventoryType;

  @Column({ type: 'jsonb', default: () => "'{}'" })
  scope: InventoryScope;

  @Column({ type: 'varchar', length: 25, name: 'freeze_mode', default: FreezeMode.ALLOW_SALES_WITH_DELTA })
  freezeMode: FreezeMode;

  @Column({ type: 'varchar', length: 12, default: InventoryStatus.DRAFT })
  status: InventoryStatus;

  @Column({ type: 'varchar', length: 255, nullable: true })
  label: string | null;

  @Column({ type: 'timestamptz', name: 'started_at', nullable: true })
  startedAt: Date | null;

  @Column({ type: 'uuid', name: 'started_by_id', nullable: true })
  startedById: string | null;

  @Column({ type: 'timestamptz', name: 'validated_at', nullable: true })
  validatedAt: Date | null;

  @Column({ type: 'uuid', name: 'validated_by_id', nullable: true })
  validatedById: string | null;

  @Column({ type: 'decimal', precision: 16, scale: 2, name: 'expected_value', default: 0, transformer: decimalTransformer })
  expectedValue: number;

  @Column({ type: 'decimal', precision: 16, scale: 2, name: 'counted_value', default: 0, transformer: decimalTransformer })
  countedValue: number;

  @Column({ type: 'decimal', precision: 16, scale: 2, name: 'variance_value', default: 0, transformer: decimalTransformer })
  varianceValue: number;

  @Column({ type: 'int', name: 'line_count', default: 0 })
  lineCount: number;

  @Column({ type: 'int', name: 'lines_counted', default: 0 })
  linesCounted: number;

  @Column({ type: 'int', name: 'lines_with_variance', default: 0 })
  linesWithVariance: number;

  @Column({ type: 'uuid', name: 'created_by_id', nullable: true })
  createdById: string | null;

  @CreateDateColumn({ type: 'timestamptz', name: 'created_at' })
  createdAt: Date;

  @UpdateDateColumn({ type: 'timestamptz', name: 'updated_at' })
  updatedAt: Date;
}

/** One lot (or a lot found on the shelf) in a count. */
@Entity('pharmacy_inventory_count')
@Index('IDX_pharmacy_inventory_count_session', ['sessionId'])
@Index('IDX_pharmacy_inventory_count_product', ['productId'])
export class InventoryCountEntity {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column({ type: 'uuid', name: 'session_id' })
  sessionId: string;

  @Column({ type: 'uuid', name: 'product_id' })
  productId: string;

  @Column({ type: 'varchar', length: 255, name: 'product_name' })
  productName: string;

  @Column({ type: 'varchar', length: 60, name: 'shelf_location', nullable: true })
  shelfLocation: string | null;

  /** Null = a lot found on the shelf that the software did not know */
  @Column({ type: 'uuid', name: 'lot_id', nullable: true })
  lotId: string | null;

  @Column({ type: 'varchar', length: 100, name: 'batch_number', nullable: true })
  batchNumber: string | null;

  @Column({ type: 'date', name: 'expiry_date', nullable: true })
  expiryDate: string | null;

  @Column({ type: 'int', name: 'expected_qty', default: 0 })
  expectedQty: number;

  @Column({ type: 'int', name: 'counted_qty', nullable: true })
  countedQty: number | null;

  /** ALLOW_SALES_WITH_DELTA: stock moved on this lot after the snapshot */
  @Column({ type: 'int', name: 'movements_since_snapshot', default: 0 })
  movementsSinceSnapshot: number;

  @Column({ type: 'int', name: 'variance_qty', default: 0 })
  varianceQty: number;

  @Column({ type: 'decimal', precision: 12, scale: 4, name: 'unit_cost', default: 0, transformer: decimalTransformer })
  unitCost: number;

  @Column({ type: 'decimal', precision: 16, scale: 2, name: 'variance_value', default: 0, transformer: decimalTransformer })
  varianceValue: number;

  @Column({ type: 'boolean', name: 'needs_recount', default: false })
  needsRecount: boolean;

  @Column({ type: 'uuid', name: 'counted_by_id', nullable: true })
  countedById: string | null;

  @Column({ type: 'timestamptz', name: 'counted_at', nullable: true })
  countedAt: Date | null;

  @Column({ type: 'varchar', length: 500, nullable: true })
  note: string | null;

  @UpdateDateColumn({ type: 'timestamptz', name: 'updated_at' })
  updatedAt: Date;
}
