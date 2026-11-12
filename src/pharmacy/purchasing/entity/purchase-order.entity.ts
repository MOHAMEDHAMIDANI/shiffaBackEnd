import { Column, Entity, Index, JoinColumn, ManyToOne, OneToMany, PrimaryGeneratedColumn } from 'typeorm';
import { BaseClinicScopedEntity } from 'src/common/base/base-clinic-scoped.entity';
import { decimalTransformer } from '../../common/decimal.transformer';
import { PharmacySupplierEntity } from './supplier.entity';
import { PharmacyProductEntity } from '../../products/entity/pharmacy-product.entity';

export enum PurchaseOrderStatus {
  DRAFT = 'DRAFT',
  SENT = 'SENT',
  PARTIALLY_RECEIVED = 'PARTIALLY_RECEIVED',
  RECEIVED = 'RECEIVED',
  CANCELLED = 'CANCELLED',
}

/** Bon de commande (plan step 04). */
@Entity('pharmacy_purchase_order')
@Index('IDX_pharmacy_po_clinic_status', ['clinicId', 'status'])
export class PurchaseOrderEntity extends BaseClinicScopedEntity {
  @Column({ type: 'varchar', length: 40 })
  number: string;

  @Column({ type: 'uuid', name: 'supplier_id' })
  supplierId: string;

  @ManyToOne(() => PharmacySupplierEntity)
  @JoinColumn({ name: 'supplier_id' })
  supplier?: PharmacySupplierEntity;

  @Column({ type: 'uuid', name: 'branch_id', nullable: true })
  branchId: string | null;

  @Column({ type: 'varchar', length: 20, default: PurchaseOrderStatus.DRAFT })
  status: PurchaseOrderStatus;

  @Column({ type: 'date', name: 'order_date' })
  orderDate: string;

  @Column({ type: 'date', name: 'expected_date', nullable: true })
  expectedDate: string | null;

  @Column({ type: 'text', nullable: true })
  notes: string | null;

  @Column({ type: 'decimal', precision: 14, scale: 2, name: 'total_ht', default: 0, transformer: decimalTransformer })
  totalHT: number;

  @Column({ type: 'decimal', precision: 14, scale: 2, name: 'total_tva', default: 0, transformer: decimalTransformer })
  totalTVA: number;

  @Column({ type: 'decimal', precision: 14, scale: 2, name: 'total_ttc', default: 0, transformer: decimalTransformer })
  totalTTC: number;

  @Column({ type: 'timestamptz', name: 'sent_at', nullable: true })
  sentAt: Date | null;

  @Column({ type: 'varchar', length: 15, name: 'sent_via', nullable: true })
  sentVia: string | null;

  @OneToMany(() => PurchaseOrderItemEntity, (i) => i.order, { cascade: true })
  items?: PurchaseOrderItemEntity[];
}

@Entity('pharmacy_purchase_order_item')
export class PurchaseOrderItemEntity {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Index()
  @Column({ type: 'uuid', name: 'order_id' })
  orderId: string;

  @ManyToOne(() => PurchaseOrderEntity, (o) => o.items, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'order_id' })
  order?: PurchaseOrderEntity;

  @Column({ type: 'uuid', name: 'product_id' })
  productId: string;

  @ManyToOne(() => PharmacyProductEntity)
  @JoinColumn({ name: 'product_id' })
  product?: PharmacyProductEntity;

  @Column({ type: 'int', name: 'qty_ordered' })
  qtyOrdered: number;

  /** Denormalized from validated receipts */
  @Column({ type: 'int', name: 'qty_received', default: 0 })
  qtyReceived: number;

  @Column({ type: 'decimal', precision: 12, scale: 2, name: 'unit_price_ht', default: 0, transformer: decimalTransformer })
  unitPriceHT: number;

  @Column({ type: 'decimal', precision: 5, scale: 2, name: 'tva_rate', default: 0, transformer: decimalTransformer })
  tvaRate: number;

  @Column({ type: 'decimal', precision: 5, scale: 2, name: 'discount_rate', default: 0, transformer: decimalTransformer })
  discountRate: number;

  @Column({ type: 'decimal', precision: 14, scale: 2, name: 'line_total_ht', default: 0, transformer: decimalTransformer })
  lineTotalHT: number;

  @Column({ type: 'int', default: 0 })
  position: number;
}
