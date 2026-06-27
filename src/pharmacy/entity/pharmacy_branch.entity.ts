import {
  Entity,
  PrimaryGeneratedColumn,
  Column,
  CreateDateColumn,
  UpdateDateColumn,
  DeleteDateColumn,
  ManyToOne,
  JoinColumn,
  OneToMany,
} from 'typeorm';
import { PharmacyEntity } from './pharmacy.entity';
import { PharmacyMedicationStockEntity } from './pharmacy_medication_stock.entity';

@Entity('pharmacy_branch')
export class PharmacyBranchEntity {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column({ type: 'boolean', default: false })
  isMainBranch: boolean;

  @ManyToOne(() => PharmacyEntity, (pharmacy) => pharmacy.branches, {
    onDelete: 'CASCADE',
  })
  @JoinColumn({ name: 'pharmacy_id' })
  pharmacy: PharmacyEntity;

  @Column({ name: 'pharmacy_id', type: 'uuid' })
  pharmacyId: string;

  @Column({ type: 'varchar', length: 255 })
  address: string;

  @Column({ type: 'varchar', length: 100, nullable: true })
  wilaya: string;

  @Column({ type: 'varchar', length: 100, nullable: true })
  commune: string;

  @Column({ type: 'double precision' })
  latitude: number;

  @Column({ type: 'double precision' })
  longitude: number;

  @Column({ type: 'varchar', length: 20, nullable: true })
  phoneNumber: string;

  @Column({ type: 'varchar', length: 255, nullable: true })
  email: string;

  @Column({ type: 'jsonb', nullable: true })
  operatingHours: any;

  @Column({ type: 'json', nullable: true })
  openDays: any;

  @Column({ type: 'time', default: '08:00:00' })
  openingTime: string;

  @Column({ type: 'time', default: '17:00:00' })
  closingTime: string;

  @Column({ type: 'boolean', default: true })
  openState: boolean;

  @Column({ type: 'boolean', default: true })
  openStatus: boolean;

  @Column({ type: 'boolean', default: true })
  isActive: boolean;

  @Column({ type: 'text', nullable: true })
  logoImageUrl: string | null;

  @Column({ type: 'text', nullable: true })
  bannerImageUrl: string | null;

  @Column({ type: 'jsonb', nullable: true })
  faqs: any[];

  @Column({ type: 'jsonb', nullable: true })
  services: any[] | null;

  @Column({ type: 'text', array: true, default: () => "'{}'" })
  acceptedInsurance: string[];

  @OneToMany(() => PharmacyMedicationStockEntity, (stock) => stock.branch)
  stock: PharmacyMedicationStockEntity[];

  @CreateDateColumn({ type: 'timestamptz' })
  createdAt: Date;

  @UpdateDateColumn({ type: 'timestamptz' })
  updatedAt: Date;

  @DeleteDateColumn({ type: 'timestamptz', name: 'deleted_at', nullable: true })
  deletedAt: Date | null;
}
