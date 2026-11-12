import { Column, Entity, Index, JoinColumn, ManyToOne, OneToMany, PrimaryGeneratedColumn } from 'typeorm';
import { BaseClinicScopedEntity } from 'src/common/base/base-clinic-scoped.entity';
import { decimalTransformer } from '../../common/decimal.transformer';
import { PharmacySupplierEntity } from './supplier.entity';
import { PharmacyProductEntity } from '../../products/entity/pharmacy-product.entity';

export enum GoodsReceiptStatus {
  DRAFT = 'DRAFT',
  VALIDATED = 'VALIDATED',
  CANCELLED = 'CANCELLED',
}

/**
 * Bon de réception (plan step 04). Validating it creates/increments lots
 * through the stock ledger, updates prices and the supplier balance.
 */
@Entity('pharmacy_goods_receipt')
@Index('IDX_pharmacy_gr_clinic_status', ['clinicId', 'status'])
export class GoodsReceiptEntity extends BaseClinicScopedEntity {
  @Column({ type: 'varchar', length: 40 })
  number: string;

  @Column({ type: 'uuid', name: 'supplier_id' })
  supplierId: string;

  @ManyToOne(() => PharmacySupplierEntity)
  @JoinColumn({ name: 'supplier_id' })
  supplier?: PharmacySupplierEntity;

  @Index()
  @Column({ type: 'uuid', name: 'purchase_order_id', nullable: true })
  purchaseOrderId: string | null;

  @Column({ type: 'uuid', name: 'branch_id', nullable: true })
  branchId: string | null;

  @Column({ type: 'varchar', length: 15, default: GoodsReceiptStatus.DRAFT })
  status: GoodsReceiptStatus;

  @Column({ type: 'date', name: 'receipt_date' })
  receiptDate: string;

  @Column({ type: 'varchar', length: 60, name: 'supplier_invoice_number', nullable: true })
  supplierInvoiceNumber: string | null;

  @Column({ type: 'date', name: 'supplier_invoice_date', nullable: true })
  supplierInvoiceDate: string | null;

  @Column({ type: 'varchar', length: 60, name: 'delivery_note_number', nullable: true })
  deliveryNoteNumber: string | null;

  @Column({ type: 'text', nullable: true })
  notes: string | null;

  @Column({ type: 'decimal', precision: 14, scale: 2, name: 'total_ht', default: 0, transformer: decimalTransformer })
  totalHT: number;

  @Column({ type: 'decimal', precision: 14, scale: 2, name: 'total_tva', default: 0, transformer: decimalTransformer })
  totalTVA: number;

  @Column({ type: 'decimal', precision: 14, scale: 2, name: 'discount_total', default: 0, transformer: decimalTransformer })
  discountTotal: number;

  @Column({ type: 'decimal', precision: 14, scale: 2, name: 'total_ttc', default: 0, transformer: decimalTransformer })
  totalTTC: number;

  @Column({ type: 'timestamptz', name: 'validated_at', nullable: true })
  validatedAt: Date | null;

  @Column({ type: 'uuid', name: 'validated_by_id', nullable: true })
  validatedById: string | null;

  @OneToMany(() => GoodsReceiptItemEntity, (i) => i.receipt, { cascade: true })
  items?: GoodsReceiptItemEntity[];
}

@Entity('pharmacy_goods_receipt_item')
export class GoodsReceiptItemEntity {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Index()
  @Column({ type: 'uuid', name: 'receipt_id' })
  receiptId: string;

  @ManyToOne(() => GoodsReceiptEntity, (r) => r.items, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'receipt_id' })
  receipt?: GoodsReceiptEntity;

  @Column({ type: 'uuid', name: 'product_id' })
  productId: string;

  @ManyToOne(() => PharmacyProductEntity)
  @JoinColumn({ name: 'product_id' })
  product?: PharmacyProductEntity;

  @Column({ type: 'uuid', name: 'purchase_order_item_id', nullable: true })
  purchaseOrderItemId: string | null;

  @Column({ type: 'varchar', length: 100, name: 'batch_number', nullable: true })
  batchNumber: string | null;

  @Column({ type: 'date', name: 'expiry_date', nullable: true })
  expiryDate: string | null;

  @Column({ type: 'int', name: 'qty_received', default: 0 })
  qtyReceived: number;

  /** Unités gratuites (UG) */
  @Column({ type: 'int', name: 'qty_free', default: 0 })
  qtyFree: number;

  @Column({ type: 'decimal', precision: 12, scale: 2, name: 'unit_price_ht', default: 0, transformer: decimalTransformer })
  unitPriceHT: number;

  @Column({ type: 'decimal', precision: 5, scale: 2, name: 'tva_rate', default: 0, transformer: decimalTransformer })
  tvaRate: number;

  @Column({ type: 'decimal', precision: 5, scale: 2, name: 'discount_rate', default: 0, transformer: decimalTransformer })
  discountRate: number;

  @Column({ type: 'decimal', precision: 12, scale: 2, name: 'ppa_on_box', nullable: true, transformer: decimalTransformer })
  ppaOnBox: number | null;

  @Column({ type: 'decimal', precision: 12, scale: 2, nullable: true, transformer: decimalTransformer })
  shp: number | null;

  @Column({ type: 'decimal', precision: 14, scale: 2, name: 'line_total_ht', default: 0, transformer: decimalTransformer })
  lineTotalHT: number;

  @Column({ type: 'boolean', name: 'update_product_price', default: true })
  updateProductPrice: boolean;

  /** Lot created/incremented at validation */
  @Column({ type: 'uuid', name: 'lot_id', nullable: true })
  lotId: string | null;

  @Column({ type: 'int', default: 0 })
  position: number;
}
