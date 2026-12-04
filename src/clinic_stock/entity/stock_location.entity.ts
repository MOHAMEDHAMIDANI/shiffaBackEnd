import { Column, CreateDateColumn, Entity, Index, PrimaryGeneratedColumn, UpdateDateColumn } from 'typeorm';

/**
 * Where stock sits inside a branch: the main store (default when an item has no location),
 * or a service / ward store of a hospital ("dotation" of a care unit).
 */
@Entity('stock_location')
@Index('IDX_stock_location_branch', ['branchId'])
export class StockLocationEntity {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column({ type: 'uuid', name: 'clinic_id' })
  clinicId: string;

  @Column({ type: 'uuid', name: 'branch_id' })
  branchId: string;

  @Column({ type: 'varchar', length: 120 })
  name: string;

  /** MAIN (central store) · SERVICE · WARD */
  @Column({ type: 'varchar', length: 10, default: 'SERVICE' })
  kind: 'MAIN' | 'SERVICE' | 'WARD';

  @Column({ type: 'uuid', name: 'service_id', nullable: true })
  serviceId: string | null;

  @Column({ type: 'uuid', name: 'ward_id', nullable: true })
  wardId: string | null;

  @Column({ type: 'boolean', name: 'is_active', default: true })
  isActive: boolean;

  @CreateDateColumn({ type: 'timestamptz', name: 'created_at' })
  createdAt: Date;

  @UpdateDateColumn({ type: 'timestamptz', name: 'updated_at' })
  updatedAt: Date;
}
