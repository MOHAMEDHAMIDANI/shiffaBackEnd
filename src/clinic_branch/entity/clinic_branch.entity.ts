import { AppointmentEntity } from 'src/appointment/entity/appointment.entity';
import { ClinicEntity } from 'src/clinic/entity/clinic.entity';
import { DoctorEntity } from 'src/doctor/entity/doctor.entity';
import {
  Column,
  CreateDateColumn,
  Entity,
  Index,
  JoinColumn,
  ManyToMany,
  ManyToOne,
  OneToMany,
  PrimaryGeneratedColumn,
  UpdateDateColumn,
} from 'typeorm';
export interface AppointmentPreferences {
  enabled: boolean;
  onlineBookingEnabled: boolean;
  defaultSlotDuration: number; // minutes
  maxDailyAppointments: number;
  maxPatientsPerSlot: number;
  bufferTimeBetweenSlots: number; // minutes
  advanceBookingDays: number; // how far ahead patients can book
  cancellationWindowHours: number; // how late they can cancel
  reminderEnabled: boolean;
}
export interface ClinicFAQ {
  question: string;
  answer: string;
}
export interface BranchService {
  title: string;
  description: string;
  highlights: [string?, string?, string?];
}
@Entity('clinic_branch')
export class ClinicBranchEntity {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column({ type: 'boolean', default: false })
  isMainBranch: boolean;

  @ManyToOne(() => ClinicEntity, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'clinic_id' })
  clinic: ClinicEntity;

  @Column({ name: 'clinic_id' })
  clinicId: string;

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

  @Column({ type: 'boolean', default: true })
  isActive: boolean;

  @CreateDateColumn({ type: 'timestamptz' })
  createdAt: Date;

  @UpdateDateColumn({ type: 'timestamptz' })
  updatedAt: Date;

  @Column({ type: 'varchar', length: 255, nullable: true })
  email: string;

  @Column({ type: 'text', nullable: true })
  logoImageUrl: string | null;

  @Column({ type: 'text', nullable: true })
  bannerImageUrl: string | null;

  @Column({ type: 'jsonb', nullable: true })
  faqs: ClinicFAQ[];

  @Column({ type: 'jsonb', nullable: true })
  services: BranchService[] | null;

  @Column({ type: 'jsonb', nullable: true })
  appointmentPreferences: AppointmentPreferences | null;

  @Column({ type: 'double precision', default: 0 })
  rating: number;

  @Column({ type: 'int', default: 0 })
  ratingCount: number;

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

  @Column({ type: 'boolean', default: true })
  openStatus: boolean;

  @Column({ type: 'text', array: true, default: () => "'{}'" })
  acceptedInsurance: string[];

  @Column({ type: 'int', nullable: true })
  maxDoctors: number | null;

  /**
   * PER_DOCTOR: each doctor has his own queue + appointment book (default).
   * SHARED: one queue + one appointment book for the whole branch; the doctor
   * who calls / starts the patient takes it.
   */
  @Column({
    name: 'scheduling_mode',
    type: 'enum',
    enum: ['PER_DOCTOR', 'SHARED'],
    enumName: 'branch_scheduling_mode',
    default: 'PER_DOCTOR',
  })
  schedulingMode: 'PER_DOCTOR' | 'SHARED';

  @Column({ type: 'json', nullable: true })
  branchQueueSettings: {
    holdBehavior?: 'KEEP_POSITION' | 'GO_TO_END' | 'NEW_TICKET';
    useSharedQueue?: boolean;
    dispatchMode?: 'MANUAL' | 'ROUND_ROBIN' | 'LEAST_BUSY';
    autoCallNext?: boolean;
    maxQueueSize?: number | null;
    onlineJoinEnabled?: boolean;
    displayConfig?: {
      showDoctorName?: boolean;
      showEstimatedWait?: boolean;
      showQueueLength?: boolean;
    };
  };
}
