import { ClinicEntity } from 'src/clinic/entity/clinic.entity';
import { ClinicBranchEntity } from 'src/clinic_branch/entity/clinic_branch.entity';
import { stock_status } from 'src/common/enum/all.enum';
import {
  Entity,
  PrimaryGeneratedColumn,
  Column,
  ManyToOne,
  JoinColumn,
  CreateDateColumn,
  UpdateDateColumn,
  Index,
} from 'typeorm';
@Index(['clinicId', 'itemName'])
@Index(['clinicId', 'status'])
@Entity('clinic_stock')
export class ClinicStockEntity {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @ManyToOne(() => ClinicEntity)
  @JoinColumn({ name: 'clinic_id' })
  clinic: ClinicEntity;

  @Index()
  @Column({ name: 'clinic_id' })
  clinicId: string;

  @ManyToOne(() => ClinicBranchEntity, { nullable: true })
  @JoinColumn({ name: 'branch_id' })
  branch: ClinicBranchEntity;

  @Index()
  @Column({ name: 'branch_id', nullable: true })
  branchId: string;

  @Column({ type: 'varchar', length: 255 })
  itemName: string;

  @Column({ type: 'int', default: 0 })
  quantity: number;

  @Column({ type: 'varchar', length: 50 })
  unit: string;

  @Index()
  @Column({ name: 'category_id', nullable: true })
  categoryId: string;

  @Column({ type: 'int', default: 0 })
  threshold: number;

  /** Stock location (null = the branch's main store) */
  @Column({ type: 'uuid', name: 'location_id', nullable: true })
  locationId: string | null;

  /** Quantity to order when below the threshold (null = suggest from the threshold) */
  @Column({ type: 'int', name: 'reorder_qty', nullable: true })
  reorderQty: number | null;

  @Column({ type: 'enum', enum: stock_status, default: stock_status.IN_STOCK })
  status: stock_status;

  @Column({ type: 'decimal', precision: 10, scale: 2, nullable: true })
  unitCost: number;

  @CreateDateColumn({ type: 'timestamptz' })
  createdAt: Date;

  @UpdateDateColumn({ type: 'timestamptz' })
  updatedAt: Date;
}
