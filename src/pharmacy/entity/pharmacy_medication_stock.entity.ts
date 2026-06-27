import { PharmacyEntity } from 'src/pharmacy/entity/pharmacy.entity';
import { PharmacyBranchEntity } from './pharmacy_branch.entity';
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

@Index(['pharmacyId', 'branchId', 'medicationId'])
@Index(['branchId', 'status'])
@Index(['branchId', 'expiryDate'])
@Entity('pharmacy_medication_stock')
export class PharmacyMedicationStockEntity {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @ManyToOne(() => PharmacyEntity, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'pharmacy_id' })
  pharmacy: PharmacyEntity;

  @Column({ name: 'pharmacy_id' })
  pharmacyId: string;

  @ManyToOne(() => PharmacyBranchEntity, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'branch_id' })
  branch: PharmacyBranchEntity;

  @Column({ name: 'branch_id' })
  branchId: string;

  @ManyToOne(() => MedicationCatalogEntity, { nullable: true })
  @JoinColumn({ name: 'medication_id' })
  medication: MedicationCatalogEntity;

  @Column({ name: 'medication_id', nullable: true })
  medicationId: string;

  @Column({
    name: 'custom_medication_name',
    type: 'varchar',
    length: 255,
    nullable: true,
  })
  customMedicationName: string;

  @Column({ type: 'varchar', length: 50, nullable: true })
  dosage: string;

  @Column({ type: 'int', default: 0 })
  quantity: number;

  @Column({ type: 'varchar', length: 50 })
  unit: string;

  @Column({ type: 'date', nullable: true })
  expiryDate: Date;

  @Column({ type: 'int', default: 0 })
  threshold: number;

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

  @Column({ type: 'decimal', precision: 10, scale: 2, nullable: true })
  sellingPrice: number;

  @CreateDateColumn({ type: 'timestamptz' })
  createdAt: Date;

  @UpdateDateColumn({ type: 'timestamptz' })
  updatedAt: Date;
}
