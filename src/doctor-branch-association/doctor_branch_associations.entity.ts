import {
  Entity,
  PrimaryGeneratedColumn,
  Column,
  CreateDateColumn,
  UpdateDateColumn,
  ManyToOne,
  JoinColumn,
  Index,
  Unique,
} from 'typeorm';
import { DoctorEntity } from '../doctor/entity/doctor.entity';
import { ClinicBranchEntity } from 'src/clinic_branch/entity/clinic_branch.entity';

@Entity('doctor_branch_associations')
@Unique(['doctorId', 'branchId'])
@Index(['doctorId', 'isActive'])
@Index(['branchId', 'isActive'])
export class DoctorBranchAssociationEntity {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @ManyToOne(() => DoctorEntity, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'doctor_id' })
  doctor: DoctorEntity;

  @Column({ name: 'doctor_id' })
  doctorId: string;

  @ManyToOne(() => ClinicBranchEntity, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'branch_id' })
  branch: ClinicBranchEntity;

  @Column({ name: 'branch_id' })
  branchId: string;

  @Column({ type: 'decimal', precision: 10, scale: 2, nullable: true })
  consultationFee: number;

  @Column({ type: 'json', nullable: true })
  workingHours: {
    [dayOfWeek: number]: {
      isWorking: boolean;
      startTime: string;
      endTime: string;
      breaks?: Array<{ start: string; end: string; reason: string }>;
    };
  };

  @Column({ type: 'int', nullable: true })
  appointmentDuration: number;

  @Column({ type: 'json', nullable: true })
  scheduleOverrides: Array<{
    date: string;
    isWorking: boolean;
    startTime?: string;
    endTime?: string;
    reason: string;
  }>;

  @Column({ type: 'date', array: true, default: () => "'{}'" })
  unavailableDates: string[];

  /**
   * 🏥 ASSOCIATION TYPE
   * - PRIMARY: Main workplace
   * - PART_TIME: Regular part-time work
   * - VISITING: Occasional visits
   * - CONTRACT: Contract-based work
   */
  @Column({
    type: 'enum',
    enum: ['PRIMARY', 'PART_TIME', 'VISITING', 'CONTRACT'],
    default: 'PART_TIME',
  })
  associationType: string;

  /**
   * 💼 EMPLOYMENT STATUS
   * - FULL_TIME: Employed by the clinic
   * - PART_TIME: Part-time employee
   * - CONTRACTOR: Independent contractor
   * - VISITING: Visiting doctor
   */
  @Column({
    type: 'enum',
    enum: ['FULL_TIME', 'PART_TIME', 'CONTRACTOR', 'VISITING'],
    default: 'CONTRACTOR',
  })
  employmentType: string;

  @Column({ type: 'boolean', default: true })
  isActive: boolean;

  /** Overrides the branch's booking mode for this doctor (null = follow the branch). */
  @Column({ type: 'varchar', length: 12, name: 'booking_mode', nullable: true })
  bookingMode: 'APPOINTMENTS' | 'QUEUE' | 'BOTH' | null;

  @Column({ type: 'int', default: 1 })
  maxPatientsPerSlot: number;

  /** Cached copy of the leave ledger's balance (the ledger is the reference). */
  @Column({ type: 'numeric', precision: 7, scale: 2, default: 0, transformer: { to: (v: number) => v, from: (v: string | null) => (v == null ? (v as any) : Number(v)) } })
  leaveCredits: number;
  /**
   * 📋 CONTRACT/AGREEMENT DETAILS
   */
  @Column({ type: 'text', nullable: true })
  contractDetails: string;

  @Column({ type: 'date', nullable: true })
  contractStartDate: Date;

  @Column({ type: 'date', nullable: true })
  contractEndDate: Date;

  @Column({ type: 'boolean', default: false })
  contractRenewalAuto: boolean;

  @Column({ type: 'boolean', default: false })
  scheduleNeedsReset: boolean;

  @CreateDateColumn({ type: 'timestamptz' })
  createdAt: Date;

  @UpdateDateColumn({ type: 'timestamptz' })
  updatedAt: Date;
}
