import { ClinicEntity } from 'src/clinic/entity/clinic.entity';
import { ClinicBranchEntity } from 'src/clinic_branch/entity/clinic_branch.entity';
import { stock_status } from 'src/common/enum/all.enum';
import { MedicationCatalogEntity } from 'src/medication_catalog/entity/medication_catalog.entity';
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

@Index(['clinicId', 'medicationId'])
@Index(['clinicId', 'status'])
@Index(['clinicId', 'expiryDate'])
@Index(['clinicId', 'batchNumber'])
@Index(['branchId', 'status'])
@Entity('clinic_medication_stock')
export class ClinicMedicationStockEntity {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @ManyToOne(() => ClinicEntity)
  @JoinColumn({ name: 'clinic_id' })
  clinic: ClinicEntity;

  @Column({ name: 'clinic_id' })
  clinicId: string;

  @ManyToOne(() => ClinicBranchEntity, { nullable: true })
  @JoinColumn({ name: 'branch_id' })
  branch: ClinicBranchEntity;

  @Column({ name: 'branch_id', nullable: true })
  branchId: string;

  @ManyToOne(() => MedicationCatalogEntity, { nullable: true })
  @JoinColumn({ name: 'medication_id' })
  medication: MedicationCatalogEntity;

  @Column({ name: 'medication_id', nullable: true })
  medicationId: string;

  @Column({ type: 'varchar', length: 255, nullable: true })
  customMedicationName: string;

  @Column({ type: 'varchar', length: 50, nullable: true })
  dosage: string;

  @Column({ type: 'int', default: 0 })
  quantity: number;

  @Column({ type: 'varchar', length: 50 })
  unit: string;

  @Column({ type: 'date', nullable: true })
  expiryDate: Date;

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

  @Column({ type: 'varchar', length: 100, nullable: true })
  batchNumber: string;

  @Column({ type: 'date', nullable: true })
  purchaseDate: Date;

  @Column({ type: 'varchar', length: 200, nullable: true })
  supplier: string;

  @Column({ type: 'decimal', precision: 10, scale: 2, nullable: true })
  unitCost: number;

  @CreateDateColumn({ type: 'timestamptz' })
  createdAt: Date;

  @UpdateDateColumn({ type: 'timestamptz' })
  updatedAt: Date;
}
