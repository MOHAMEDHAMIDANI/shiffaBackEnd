import { clinic_type, role_type } from 'src/common/enum/all.enum';
import { Entity, PrimaryGeneratedColumn, Column, CreateDateColumn, UpdateDateColumn, Index } from 'typeorm';

@Entity('clinic')
export class ClinicEntity {

  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column({ type: 'varchar', length: 200 })
  name: string;

  @Column({ type: 'text' })
  address: string;

  @Column({ type: 'varchar', length: 20, unique: true })
  @Index()
  phone: string;

  @Column({ type: 'varchar', length: 6, nullable: true })
  otp: string;

  @Column({ type: 'enum', enum: role_type, default: role_type.CLINIC_ADMIN })
  role: role_type;

  @Column({ type: 'boolean', default: false })
  isPhoneVerified: boolean;

  @Column({ type: 'timestamp', nullable: true })
  verificationExpiresAt: Date;

  @Column({ type: 'double precision', default: 0 })
  rating: number;

  @Column({ type: 'double precision' })
  longitude: number;

  @Column({ type: 'double precision' })
  latitude: number;

  @Column({ type: 'text' })
  description: string;

  @Column({ type: 'boolean', default: false })
  isVerified: boolean;

  @Column({ type: 'timestamptz', nullable: true })
  verifiedAt: Date;

  @Column({ type: 'json', nullable: true })
  openDays: any;

  @Column({ type: 'text', array: true, default: () => "'{}'" })
  closedDays: string[];

  @Column({ type: 'interval', default: '30 minutes' })
  appointmentDuration: string;

  @Column({ type: 'boolean', default: true })
  openState: boolean;

  @Column({ type: 'time', default: '08:00:00' })
  openingTime: string;

  @Column({ type: 'time', default: '17:00:00' })
  closingTime: string;

  @Column({ type: 'enum', enum: clinic_type, default: clinic_type.GENERAL })
  type: clinic_type;

  @Column({ type: 'int', default: 0 })
  ratingCount: number;

  @Column({ type: 'varchar', length: 50 })
  subscriptionPlan: string;

  @Column({ type: 'varchar', length: 50 })
  status: string;

  @Column({ type: 'json', nullable: true })
  documents: any;

  @CreateDateColumn({ type: 'timestamptz' })
  createdAt: Date;

  @UpdateDateColumn({ type: 'timestamptz' })
  updatedAt: Date;

  @Column({ type: 'varchar', length: 100, unique: true })
  @Index()
  subdomain: string;

  @Column({ type: 'boolean', default: true })
  documentUploadEnabled: boolean;

  @Column({ type: 'text', nullable: true })
  bannerImageUrl: string;

  @Column({ type: 'text', nullable: true })
  websiteUrl: string;

  @Column({ type: 'boolean', default: true })
  onlineBookingEnabled: boolean;

  @Column({ type: 'boolean', default: true })
  walkInEnabled: boolean;

  @Column({ type: 'int', default: 30 })
  defaultSlotDuration: number;

  @Column({ type: 'int', default: 10 })
  maxDailyAppointments: number;

  @Column({ type: 'int', default: 1 })
  maxPatientsPerSlot: number;
}
