import { LaboratoryEntity } from 'src/laboratory/entity/laboratory.entity';
import {
  Entity,
  PrimaryGeneratedColumn,
  Column,
  ManyToOne,
  JoinColumn,
  CreateDateColumn,
  UpdateDateColumn,
  DeleteDateColumn,
  Index,
} from 'typeorm';

@Entity('laboratory_branch')
export class LaboratoryBranchEntity {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @ManyToOne(() => LaboratoryEntity, (lab) => lab.branches, {
    onDelete: 'CASCADE',
  })
  @JoinColumn({ name: 'laboratory_id' })
  laboratory: LaboratoryEntity;

  @Column({ name: 'laboratory_id' })
  laboratoryId: string;

  @Column({ type: 'varchar', length: 200 })
  name: string;

  @Column({ type: 'text', nullable: true })
  address: string;

  @Column({ type: 'varchar', length: 100, nullable: true })
  wilaya: string;

  @Column({ type: 'varchar', length: 100, nullable: true })
  commune: string;

  @Column({ type: 'varchar', length: 50, nullable: true })
  phoneNumber: string;

  @Column({ type: 'varchar', length: 100, nullable: true })
  email: string;

  @Column({ type: 'decimal', precision: 10, scale: 7, nullable: true })
  latitude: number;

  @Column({ type: 'decimal', precision: 10, scale: 7, nullable: true })
  longitude: number;

  @Column({ type: 'boolean', default: false })
  isMainBranch: boolean;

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

  @CreateDateColumn({ type: 'timestamptz' })
  createdAt: Date;

  @UpdateDateColumn({ type: 'timestamptz' })
  updatedAt: Date;

  @DeleteDateColumn({ type: 'timestamptz', name: 'deleted_at', nullable: true })
  deletedAt: Date | null;
}
