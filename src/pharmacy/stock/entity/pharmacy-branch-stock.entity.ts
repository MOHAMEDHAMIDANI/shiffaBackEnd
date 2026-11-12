import { Column, Entity, Index, PrimaryGeneratedColumn, Unique, UpdateDateColumn } from 'typeorm';
import { ProductStockStatus } from '../../products/entity/pharmacy-product.entity';

/**
 * Stock of one product in one branch (branch scoping). Written only by
 * StockLedgerService.refreshProductAggregate, next to the pharmacy-wide totals
 * kept on pharmacy_product.
 */
@Entity('pharmacy_branch_stock')
@Unique('UQ_pharmacy_branch_stock', ['productId', 'branchId'])
@Index('IDX_pharmacy_branch_stock_branch', ['clinicId', 'branchId', 'stockStatus'])
export class PharmacyBranchStockEntity {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column({ type: 'uuid', name: 'clinic_id' })
  clinicId: string;

  @Column({ type: 'uuid', name: 'branch_id' })
  branchId: string;

  @Column({ type: 'uuid', name: 'product_id' })
  productId: string;

  @Column({ type: 'int', name: 'total_quantity', default: 0 })
  totalQuantity: number;

  @Column({ type: 'int', name: 'reserved_quantity', default: 0 })
  reservedQuantity: number;

  @Column({ type: 'date', name: 'nearest_expiry', nullable: true })
  nearestExpiry: string | null;

  @Column({ type: 'varchar', length: 20, name: 'stock_status', default: ProductStockStatus.OUT_OF_STOCK })
  stockStatus: ProductStockStatus;

  @UpdateDateColumn({ type: 'timestamptz', name: 'updated_at' })
  updatedAt: Date;
}
