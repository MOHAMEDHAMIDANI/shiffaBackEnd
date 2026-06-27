import { AppointmentDayEntity } from 'src/appointment/entity/appointment-day.entity';
import { ClinicEntity } from 'src/clinic/entity/clinic.entity';
import { appointment_status } from 'src/common/enum/all.enum';
import { DoctorEntity } from 'src/doctor/entity/doctor.entity';
import { PatientEntity } from 'src/patient/entity/patient.entity';
import { UserEntity } from 'src/user/entity/user.entity';
import {
  Entity,
  PrimaryGeneratedColumn,
  Column,
  ManyToOne,
  JoinColumn,
  CreateDateColumn,
  UpdateDateColumn,
  OneToOne,
  Unique,
  Index,
} from 'typeorm';

@Entity('appointment_slot')
@Unique(['appointmentDayId', 'startTime', 'endTime'])
@Index(['appointmentDayId', 'startTime', 'endTime'])
export class AppointmentSlotEntity {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @ManyToOne(
    () => AppointmentDayEntity,
    (AppointmentDayEntity) => AppointmentDayEntity.slots,
  )
  @JoinColumn({ name: 'appointment_day_id' })
  appointmentDay: AppointmentDayEntity;

  @Column({ name: 'appointment_day_id', type: 'uuid', nullable: true })
  appointmentDayId: string;

  @ManyToOne(() => ClinicEntity)
  @JoinColumn({ name: 'clinic_id' })
  clinic: ClinicEntity;

  @Column({ name: 'clinic_id', type: 'uuid', nullable: true })
  clinicId: string;

  @Column({ name: 'branch_id', type: 'uuid', nullable: true })
  branchId: string;

  @ManyToOne(() => DoctorEntity)
  @JoinColumn({ name: 'doctor_id' })
  doctor: DoctorEntity;

  @Column({ name: 'doctor_id', type: 'uuid', nullable: true })
  doctorId: string;

  @Column({ type: 'time' }) // Stores only time (HH:MM:SS)
  startTime: string; // "03:30:00"

  @Column({ type: 'time' }) // Stores only time (HH:MM:SS)
  endTime: string; // "04:00:00"

  @Column({
    type: 'enum',
    enum: appointment_status,
    default: appointment_status.PENDING,
  })
  status: appointment_status;

  @ManyToOne(() => PatientEntity, { nullable: true })
  @JoinColumn({ name: 'patient_id' })
  user: PatientEntity;

  @Column({ name: 'user_id', type: 'uuid', nullable: true })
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
