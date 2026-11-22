import { ClinicBranchEntity } from 'src/clinic_branch/entity/clinic_branch.entity';
import { ClinicEntity } from 'src/clinic/entity/clinic.entity';
import {
  queue_hold_behavior,
  queue_session_status,
} from 'src/common/enum/all.enum';
import { DoctorEntity } from 'src/doctor/entity/doctor.entity';
import { UserEntity } from 'src/user/entity/user.entity';
import {
  Column,
  CreateDateColumn,
  Entity,
  Index,
  JoinColumn,
  ManyToOne,
  OneToMany,
  PrimaryGeneratedColumn,
  Unique,
  UpdateDateColumn,
} from 'typeorm';
import { QueueTicketEntity } from './queue_ticket.entity';

@Entity('queue_session')
export class QueueSessionEntity {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @ManyToOne(() => DoctorEntity, { nullable: true, onDelete: 'CASCADE' })
  @JoinColumn({ name: 'doctor_id' })
  doctor: DoctorEntity;

  @Index()
  @Column({ name: 'doctor_id', nullable: true })
  doctorId: string;

  /**
   * 'DOCTOR' (default, every doctor queue) or 'DEPARTMENT': the queue of a
   * whole center for a day (radiology), owned by the center, no doctor.
   */
  @Column({ type: 'varchar', length: 20, name: 'owner_type', default: 'DOCTOR' })
  ownerType: string;

  /** owner_type 'SERVICE': the hospital service (department row) this daily queue belongs to. */
  @Index()
  @Column({ name: 'service_id', type: 'uuid', nullable: true })
  serviceId: string | null;

  @ManyToOne(() => ClinicBranchEntity)
  @JoinColumn({ name: 'branch_id' })
  branch: ClinicBranchEntity;

  @Index()
  @Column({ name: 'branch_id' })
  branchId: string;

  @ManyToOne(() => ClinicEntity)
  @JoinColumn({ name: 'clinic_id' })
  clinic: ClinicEntity;

  @Column({ name: 'clinic_id' })
  clinicId: string;

  @Column({ type: 'date' })
  date: string;

  @Column({
    type: 'enum',
    enum: queue_session_status,
    default: queue_session_status.OPEN,
  })
  status: queue_session_status;

  @Column({ type: 'int', default: 0 })
  currentTicketNumber: number;

  @Column({ type: 'int', default: 0 })
  totalServed: number;

  @Column({ type: 'int', default: 0 })
  totalNoShow: number;

  @Column({ type: 'int', default: 0 })
  totalSkipped: number;

  @Column({ type: 'float', default: 0 })
  avgServiceTimeMinutes: number;

  @Column({ type: 'timestamptz', nullable: true })
  openedAt: Date;

  @Column({ type: 'timestamptz', nullable: true })
  closedAt: Date;

  @ManyToOne(() => UserEntity, { nullable: true })
  @JoinColumn({ name: 'opened_by' })
  openedByUser: UserEntity;

  @Column({ name: 'opened_by', nullable: true })
  openedBy: string;

  @Column({
    type: 'enum',
    enum: queue_hold_behavior,
    default: queue_hold_behavior.KEEP_POSITION,
  })
  holdBehavior: queue_hold_behavior;

  @OneToMany(() => QueueTicketEntity, (ticket) => ticket.queueSession)
  tickets: QueueTicketEntity[];

  @CreateDateColumn({ type: 'timestamptz' })
  createdAt: Date;

  @UpdateDateColumn({ type: 'timestamptz' })
  updatedAt: Date;
}
