import { Column, Entity, Index, JoinColumn, ManyToOne } from 'typeorm';
import { BaseClinicScopedEntity } from 'src/common/base/base-clinic-scoped.entity';
import { decimalTransformer } from '../../common/decimal.transformer';
import { PharmacyProductEntity } from './pharmacy-product.entity';

export enum LotStatus {
  ACTIVE = 'ACTIVE',
  QUARANTINE = 'QUARANTINE',
  EXPIRED = 'EXPIRED',
  EXHAUSTED = 'EXHAUSTED',
}

export const UNKNOWN_BATCH = 'SANS-LOT';

/**
 * A batch of a product (lot): batch number + expiry + quantity.
 * `quantity` and `reservedQty` are written ONLY by StockLedgerService.
 * available = quantity - reservedQty.
 */
@Entity('pharmacy_lot')
@Index('IDX_pharmacy_lot_fefo', ['productId', 'status', 'expiryDate'])
export class PharmacyLotEntity extends BaseClinicScopedEntity {
  @Column({ type: 'uuid', name: 'product_id' })
  productId: string;

  @ManyToOne(() => PharmacyProductEntity, (p) => p.lots, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'product_id' })
  product?: PharmacyProductEntity;

  @Column({ type: 'uuid', name: 'branch_id', nullable: true })
  branchId: string | null;

  @Column({ type: 'varchar', length: 100, name: 'batch_number', default: UNKNOWN_BATCH })
  batchNumber: string;

  @Column({ type: 'date', name: 'expiry_date', nullable: true })
  expiryDate: string | null;

  @Column({ type: 'int', default: 0 })
  quantity: number;

  @Column({ type: 'int', name: 'reserved_qty', default: 0 })
  reservedQty: number;

  @Column({ type: 'decimal', precision: 12, scale: 4, name: 'purchase_price', default: 0, transformer: decimalTransformer })
  purchasePrice: number;

  /** PPA printed on this lot's sticker (can differ between lots). */
  @Column({ type: 'decimal', precision: 12, scale: 2, name: 'ppa_on_box', nullable: true, transformer: decimalTransformer })
  ppaOnBox: number | null;

  @Column({ type: 'uuid', name: 'supplier_id', nullable: true })
  supplierId: string | null;

  @Column({ type: 'uuid', name: 'receipt_id', nullable: true })
  receiptId: string | null;

  @Column({ type: 'timestamptz', name: 'received_at', default: () => 'now()' })
  receivedAt: Date;

  @Column({ type: 'varchar', length: 15, default: LotStatus.ACTIVE })
  status: LotStatus;
}
