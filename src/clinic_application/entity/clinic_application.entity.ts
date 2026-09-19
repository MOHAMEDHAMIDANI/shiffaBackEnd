import {
  Entity,
  PrimaryGeneratedColumn,
  Column,
  CreateDateColumn,
  UpdateDateColumn,
} from 'typeorm';

export enum ClinicApplicationStatus {
  PENDING = 'PENDING',
  APPROVED = 'APPROVED',
  REJECTED = 'REJECTED',
}

@Entity('clinic_applications')
export class ClinicApplication {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column({ type: 'varchar', length: 255 })
  clinicName: string;

  @Column({ type: 'varchar', length: 150 })
  licenseNumber: string;

  @Column({ type: 'text' })
  address: string;

  @Column({ type: 'varchar', length: 20 })
  phone: string;

  @Column({ type: 'varchar', length: 255 })
  email: string;

  @Column({ type: 'text', nullable: true })
  message?: string;

  @Column({ type: 'varchar', length: 50, nullable: true })
  subscriptionDuration?: string;

  @Column({ type: 'int', default: 1 })
  doctorsCount: number;

  @Column({ type: 'int', default: 1 })
  branchesCount: number;

  @Column('text', { array: true, default: [] })
  selectedAddons: string[];

  @Column({ type: 'numeric', precision: 12, scale: 2, nullable: true })
  monthlyPrice?: number;

  @Column({ type: 'numeric', precision: 12, scale: 2, nullable: true })
  totalPrice?: number;

  @Column({
    type: 'enum',
    enum: ClinicApplicationStatus,
    default: ClinicApplicationStatus.PENDING,
  })
  status: ClinicApplicationStatus;

  @CreateDateColumn()
  createdAt: Date;

  @UpdateDateColumn()
  updatedAt: Date;
}
