import { ClinicEntity } from 'src/clinic/entity/clinic.entity';
import { ClinicBranchEntity } from 'src/clinic_branch/entity/clinic_branch.entity';
import { DoctorEntity } from 'src/doctor/entity/doctor.entity';
import { UserEntity } from 'src/user/entity/user.entity';
import {
  Entity,
  PrimaryGeneratedColumn,
  Column,
  ManyToOne,
  JoinColumn,
  CreateDateColumn,
  UpdateDateColumn,
  OneToMany,
} from 'typeorm';
import { RecurringPatternEntity } from './recurring-pattern.entity';
import { AppointmentEntity } from './appointment.entity';
import { getEncryptionTransformer } from 'src/encryption/encryption-transformer.factory';
@Entity('recurring_appointment')
export class RecurringAppointmentEntity {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @ManyToOne(() => UserEntity, { nullable: true })
  @JoinColumn({ name: 'user_id' })
  user: UserEntity;

  @Column({ name: 'user_id', nullable: true })
  userId: string;

  @Column({ type: 'varchar', length: 100, nullable: true })
  guestName: string;

  @Column({ type: 'varchar', length: 20, nullable: true })
  guestPhone: string;

  @Column({ type: 'varchar', length: 255, nullable: true })
  reason: string;

  @ManyToOne(() => DoctorEntity)
  @JoinColumn({ name: 'doctor_id' })
  doctor: DoctorEntity;

  @Column({ name: 'doctor_id' })
  doctorId: string;

  @ManyToOne(() => ClinicEntity)
  @JoinColumn({ name: 'clinic_id' })
  clinic: ClinicEntity;

  @Column({ name: 'clinic_id' })
  clinicId: string;

  @ManyToOne(() => ClinicBranchEntity)
  @JoinColumn({ name: 'clinic_branch_id' })
  branch: ClinicBranchEntity;

  @Column({ name: 'clinic_branch_id', nullable: true })
  branchId: string;

  @ManyToOne(() => RecurringPatternEntity)
  @JoinColumn({ name: 'pattern_id' })
  pattern: RecurringPatternEntity;

  @Column({ name: 'pattern_id' })
  patternId: string;

  @OneToMany(() => AppointmentEntity, (apt) => apt.recurringAppointment)
  appointments: AppointmentEntity[];

  @Column({ type: 'time' })
  preferredStartTime: string;

  @Column({ type: 'time' })
  preferredEndTime: string;

  @Column({ type: 'varchar', length: 50 })
  appointmentType: string;

  @Column({
    type: 'text',
    transformer: getEncryptionTransformer(),
    nullable: true,
  })
  notes: string;

  @Column({ type: 'date' })
  startDate: Date;

  @Column({ type: 'date', nullable: true })
  endDate: Date;

  @Column({ type: 'date', nullable: true })
  lastGeneratedDate: Date;

  @Column({ type: 'int', default: 0 })
  totalOccurrences: number;

  @Column({ type: 'int', default: 0 })
  skippedOccurrences: number;

  @Column({ type: 'boolean', default: false })
  autoReschedule: boolean;

  @Column({ type: 'boolean', default: true })
  notifyOnConflict: boolean;

  @Column({ type: 'boolean', default: true })
  isActive: boolean;

  @CreateDateColumn({ type: 'timestamptz' })
  createdAt: Date;

  @UpdateDateColumn({ type: 'timestamptz' })
  updatedAt: Date;
}
