import { Column, Entity, Index, JoinColumn, ManyToOne, OneToMany, PrimaryGeneratedColumn } from 'typeorm';
import { BaseClinicScopedEntity } from 'src/common/base/base-clinic-scoped.entity';
import { decimalTransformer } from '../../common/decimal.transformer';
import { PharmacySupplierEntity } from './supplier.entity';
import { PharmacyProductEntity } from '../../products/entity/pharmacy-product.entity';
import { PharmacyLotEntity } from '../../products/entity/pharmacy-lot.entity';

export enum SupplierReturnStatus {
  DRAFT = 'DRAFT',
  VALIDATED = 'VALIDATED',
  CANCELLED = 'CANCELLED',
}

export enum SupplierReturnReason {
  EXPIRED = 'EXPIRED',
  DAMAGED = 'DAMAGED',
  ERROR = 'ERROR',
  RECALL = 'RECALL',
  OTHER = 'OTHER',
}

/** Retour fournisseur (plan step 04): removes stock, credits the supplier account. */
@Entity('pharmacy_supplier_return')
@Index('IDX_pharmacy_sret_clinic_status', ['clinicId', 'status'])
export class SupplierReturnEntity extends BaseClinicScopedEntity {
  @Column({ type: 'varchar', length: 40 })
  number: string;

  @Column({ type: 'uuid', name: 'supplier_id' })
  supplierId: string;

  @ManyToOne(() => PharmacySupplierEntity)
  @JoinColumn({ name: 'supplier_id' })
  supplier?: PharmacySupplierEntity;

  @Column({ type: 'varchar', length: 15 })
  reason: SupplierReturnReason;

  @Column({ type: 'varchar', length: 15, default: SupplierReturnStatus.DRAFT })
  status: SupplierReturnStatus;

  @Column({ type: 'varchar', length: 60, name: 'credit_note_number', nullable: true })
  creditNoteNumber: string | null;

  @Column({ type: 'text', nullable: true })
  notes: string | null;

  @Column({ type: 'decimal', precision: 14, scale: 2, default: 0, transformer: decimalTransformer })
  total: number;

  @Column({ type: 'timestamptz', name: 'validated_at', nullable: true })
  validatedAt: Date | null;

  @Column({ type: 'uuid', name: 'validated_by_id', nullable: true })
  validatedById: string | null;

  @OneToMany(() => SupplierReturnItemEntity, (i) => i.supplierReturn, { cascade: true })
  items?: SupplierReturnItemEntity[];
}

@Entity('pharmacy_supplier_return_item')
export class SupplierReturnItemEntity {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Index()
  @Column({ type: 'uuid', name: 'return_id' })
  returnId: string;

  @ManyToOne(() => SupplierReturnEntity, (r) => r.items, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'return_id' })
  supplierReturn?: SupplierReturnEntity;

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

  @Column({ type: 'int' })
  qty: number;

  @Column({ type: 'decimal', precision: 12, scale: 4, name: 'unit_cost', default: 0, transformer: decimalTransformer })
  unitCost: number;

  @Column({ type: 'decimal', precision: 14, scale: 2, name: 'line_total', default: 0, transformer: decimalTransformer })
  lineTotal: number;
}
