import { AppointmentDayEntity } from 'src/appointment/entity/appointment-day.entity';
import { ClinicEntity } from 'src/clinic/entity/clinic.entity';
import { appointment_status } from 'src/common/enum/all.enum';
import { DoctorEntity } from 'src/doctor/entity/doctor.entity';
import { UserEntity } from 'src/user/entity/user.entity';
import { Entity, PrimaryGeneratedColumn, Column, ManyToOne, JoinColumn, CreateDateColumn, UpdateDateColumn, Index, OneToOne } from 'typeorm';


@Entity('appointment_slot')
@Index(['appointmentDayId', 'startTime'], { unique: true })
export class AppointmentSlotEntity {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @ManyToOne(() => AppointmentDayEntity)
  @JoinColumn({ name: 'appointment_day_id' })
  appointmentDay: AppointmentDayEntity;

  @Column({ name: 'appointment_day_id' })
  @Index()
  appointmentDayId: string;

  @ManyToOne(() => ClinicEntity)
  @JoinColumn({ name: 'clinic_id' })
  clinic: ClinicEntity;

  @Column({ name: 'clinic_id' })
  @Index()
  clinicId: string;

  @ManyToOne(() => DoctorEntity)
  @JoinColumn({ name: 'doctor_id' })
  doctor: DoctorEntity;

  @Column({ name: 'doctor_id' })
  @Index()
  doctorId: string;

  @Column({ type: 'timestamptz' })
  @Index()
  startTime: Date;

  @Column({ type: 'timestamptz' })
  @Index()
  endTime: Date;

  @Column({ type: 'enum', enum: appointment_status, default: appointment_status.PENDING })
  @Index()
  status: appointment_status;

  @ManyToOne(() => UserEntity, { nullable: true })
  @JoinColumn({ name: 'user_id' })
  user: UserEntity;

  @Column({ name: 'user_id', nullable: true })
  @Index()
  userId: string;

  @Column({ type: 'varchar', length: 20, default: 'ONLINE' })
  bookingType: string;

  @Column({ type: 'int', default: 1 })
  slotNumber: number;

  @Column({ type: 'boolean', default: false })
  isBooked: boolean;

  @Column({ type: 'boolean', default: false })
  isBlocked: boolean;

  @Column({ type: 'varchar', length: 255, nullable: true })
  blockedReason: string;

  @CreateDateColumn({ type: 'timestamptz' })
  createdAt: Date;

  @UpdateDateColumn({ type: 'timestamptz' })
  updatedAt: Date;
}