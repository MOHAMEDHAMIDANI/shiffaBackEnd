import { clinic_type, role_type } from 'src/common/enum/all.enum';
import { Entity, PrimaryGeneratedColumn, Column, CreateDateColumn, UpdateDateColumn, Index } from 'typeorm';

@Entity('clinic')
@Index(['phone'], { unique: true })
@Index(['subdomain'], { unique: true })
export class ClinicEntity {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column({ type: 'varchar', length: 200 })
  name: string;

  @Column({ type: 'text' })
  address: string;

  @Column({ type: 'varchar', length: 100, nullable: true })
  wilaya: string;

  @Column({ type: 'varchar', length: 100, nullable: true })
  commune: string;

  @Column({ type: 'varchar', length: 20, unique: true })
  @Index()
  phone: string;

  @Column({ type: 'varchar', length: 255, nullable: true })
  email: string;

  @Column({ type: 'varchar', length: 6, nullable: true })
  otp: string;

  @Column({ type: 'enum', enum: role_type, default: role_type.CLINIC_ADMIN })
  role: role_type;

  @Column({ type: 'boolean', default: false })
  isPhoneVerified: boolean;

  @Column({ type: 'timestamp', nullable: true })
  verificationExpiresAt: Date;

  @Column({ type: 'double precision', default: 0 })
  @Index()
  rating: number;

  @Column({ type: 'int', default: 0 })
  ratingCount: number;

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

  @Column({ type: 'json', nullable: true })
  closedDays: any;

  @Column({ type: 'interval', default: '30 minutes' })
  appointmentDuration: string;

  @Column({ type: 'boolean', default: true })
  openState: boolean;

  @Column({ type: 'time', default: '08:00:00' })
  openingTime: string;

  @Column({ type: 'time', default: '17:00:00' })
  closingTime: string;

  @Column({ type: 'enum', enum: clinic_type, default: clinic_type.GENERAL })
  @Index()
  type: clinic_type;

  @Column({ type: 'varchar', length: 50, default: 'FREE' })
  subscriptionPlan: string; // FREE, BASIC, PREMIUM, ENTERPRISE

  @Column({ type: 'boolean', default: true })
  openStatus: boolean;

  @Column({ type: 'varchar', length: 50, default: 'ACTIVE' })
  @Index()
  status: string; // ACTIVE, SUSPENDED, PENDING, CLOSED

  @Column({ type: 'json', nullable: true })
  documents: any;

  @Column({ type: 'varchar', length: 100, unique: true })
  @Index()
  subdomain: string;

  @Column({ type: 'boolean', default: true })
  documentUploadEnabled: boolean;

  @Column({ type: 'text', nullable: true })
  logoImageUrl: string;

  @Column({ type: 'text', nullable: true })
  bannerImageUrl: string;

  @Column({ type: 'text', nullable: true })
  websiteUrl: string;

  @Column({ type: 'text', array: true, default: () => "'{}'" })
  services: string[]; // ["Consultation", "Surgery", "Lab Tests"]

  @Column({ type: 'text', array: true, default: () => "'{}'" })
  acceptedInsurance: string[]; // Insurance providers accepted

  @Column({ type: 'boolean', default: true })
  onlineBookingEnabled: boolean;

  @Column({ type: 'boolean', default: true })
  walkInEnabled: boolean;

  @Column({ type: 'int', default: 30 })
  defaultSlotDuration: number;

  @Column({ type: 'int', default: 100 })
  maxDailyAppointments: number;

  @Column({ type: 'int', default: 1 })
  maxPatientsPerSlot: number;

  @CreateDateColumn({ type: 'timestamptz' })
  createdAt: Date;

  @UpdateDateColumn({ type: 'timestamptz' })
  updatedAt: Date;
}