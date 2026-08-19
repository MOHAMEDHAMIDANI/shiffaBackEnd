import {
  Column,
  Entity,
  ManyToOne,
  JoinColumn,
  PrimaryGeneratedColumn,
  CreateDateColumn,
  Index,
} from 'typeorm';
import { InvoiceEntity } from './invoice.entity';

@Entity('billing_invoice_item')
@Index('idx_invoice_item_source', ['invoiceId', 'sourceType', 'sourceId'], {
  unique: true,
  where: '"source_id" IS NOT NULL',
})
export class InvoiceItemEntity {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column({ type: 'uuid', name: 'invoice_id' })
  invoiceId: string;

  @ManyToOne(() => InvoiceEntity, (invoice) => invoice.items, {
    onDelete: 'CASCADE',
  })
  @JoinColumn({ name: 'invoice_id' })
  invoice: InvoiceEntity;

  @Column({ type: 'uuid', name: 'price_list_item_id', nullable: true })
  priceListItemId: string | null;

  @Column({ type: 'varchar', length: 200 })
  description: string;

  @Column({ type: 'int', default: 1 })
  quantity: number;

  @Column({ type: 'decimal', precision: 10, scale: 2, name: 'unit_price' })
  unitPrice: number;

  @Column({
    type: 'decimal',
    precision: 5,
    scale: 2,
    name: 'discount_pct',
    default: 0,
  })
  discountPct: number;

  /** Computed: quantity * unitPrice * (1 - discountPct/100) */
  @Column({ type: 'decimal', precision: 10, scale: 2 })
  total: number;

  @CreateDateColumn({ type: 'timestamptz', name: 'created_at' })
  createdAt: Date;

  @Column({ type: 'varchar', length: 50, name: 'source_type', nullable: true })
  sourceType: string | null; // e.g. 'ORDER'

  @Column({ type: 'uuid', name: 'source_id', nullable: true })
  sourceId: string | null; // orderId for radiology orders
}
