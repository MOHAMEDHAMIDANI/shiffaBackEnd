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

  /** Optional since the owner's contact is required instead. */
  @Column({ type: 'varchar', length: 20, nullable: true })
  phone?: string | null;

  @Column({ type: 'varchar', length: 255, nullable: true })
  email?: string | null;

  @Column({ type: 'text', nullable: true })
  message?: string;

  /** Owner identity given in the form: the admin approves without typing it. */
  @Column({ name: 'owner_first_name', type: 'varchar', length: 100, nullable: true })
  ownerFirstName?: string | null;

  @Column({ name: 'owner_last_name', type: 'varchar', length: 100, nullable: true })
  ownerLastName?: string | null;

  @Column({ name: 'owner_phone', type: 'varchar', length: 20, nullable: true })
  ownerPhone?: string | null;

  @Column({ name: 'owner_email', type: 'varchar', length: 255, nullable: true })
  ownerEmail?: string | null;

  @Column({ type: 'varchar', length: 60, nullable: true })
  wilaya?: string | null;

  @Column({ type: 'double precision', nullable: true })
  latitude?: number | null;

  @Column({ type: 'double precision', nullable: true })
  longitude?: number | null;

  @Column({ type: 'varchar', length: 50, nullable: true })
  subscriptionDuration?: string;

  @Column({ type: 'int', default: 1 })
  doctorsCount: number;

  @Column({ type: 'int', default: 1 })
  branchesCount: number;

  @Column('text', { array: true, default: [] })
  selectedAddons: string[];

  /** Plan type picked on Join us: CLINIC, HOSPITAL, RADIOLOGY, PHARMACY or LABORATORY */
  @Column({ type: 'varchar', length: 30, nullable: true })
  facilityType?: string | null;

  /** Number of staff accounts the facility needs */
  @Column({ type: 'int', nullable: true })
  staffCount?: number | null;

  /** Internal departments added to a clinic or hospital, with their monthly price (null = on quote) */
  @Column({ type: 'jsonb', nullable: true })
  departments?: { type: string; monthlyPrice: number | null }[] | null;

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

  @Column({ type: 'uuid', nullable: true })
  reviewedById?: string | null;

  @Column({ type: 'timestamptz', nullable: true })
  reviewedAt?: Date | null;

  @Column({ type: 'text', nullable: true })
  rejectionReason?: string | null;

  /** Owner account created when the application was approved */
  @Column({ type: 'uuid', nullable: true })
  createdOwnerId?: string | null;

  /** Facility created when the application was approved */
  @Column({ type: 'uuid', nullable: true })
  createdClinicId?: string | null;

  @CreateDateColumn()
  createdAt: Date;

  @UpdateDateColumn()
  updatedAt: Date;
}
