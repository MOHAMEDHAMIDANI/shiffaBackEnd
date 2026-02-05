import { AppointmentEntity } from 'src/appointment/entity/appointment.entity';
import { ClinicEntity } from 'src/clinic/entity/clinic.entity';
import { DoctorEntity } from 'src/doctor/entity/doctor.entity';
import { getEncryptionTransformer } from 'src/encryption/encryption-transformer.factory';
import { UserEntity } from 'src/user/entity/user.entity';
import {
  Column,
  CreateDateColumn,
  Entity,
  JoinColumn,
  ManyToOne,
  PrimaryGeneratedColumn,
  UpdateDateColumn,
} from 'typeorm';

@Entity('clinic_queue')
export class ClinicQueueEntity {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @ManyToOne(() => ClinicEntity)
  @JoinColumn({ name: 'clinic_id' })
  clinic: ClinicEntity;

  @Column({ name: 'clinic_id' })
  clinicId: string;

  @ManyToOne(() => UserEntity)
  @JoinColumn({ name: 'user_id' })
  user: UserEntity;

  @Column({ name: 'user_id' })
  userId: string;

  @ManyToOne(() => AppointmentEntity, { nullable: true })
  @JoinColumn({ name: 'appointment_id' })
  appointment: AppointmentEntity;

  @Column({ name: 'appointment_id', nullable: true })
  appointmentId: string;

  @ManyToOne(() => DoctorEntity, { nullable: true })
  @JoinColumn({ name: 'doctor_id' })
  doctor: DoctorEntity;

  @Column({ name: 'doctor_id', nullable: true })
  doctorId: string;

  @Column({ type: 'int' })
  queueNumber: number;

  @Column({ type: 'varchar', length: 50 })
  status: string;

  @Column({ type: 'varchar', length: 50, default: 'NORMAL' })
  priority: string;

  @Column({ type: 'varchar', length: 50 })
  queueType: string;

  @Column({ type: 'date' })
  queueDate: Date;

  @Column({ type: 'timestamptz' })
  checkInTime: Date;

  @Column({ type: 'timestamptz', nullable: true })
  calledTime: Date;

  @Column({ type: 'timestamptz', nullable: true })
  serviceStartTime: Date;

  @Column({ type: 'timestamptz', nullable: true })
  serviceEndTime: Date;

  @Column({ type: 'int', nullable: true })
  estimatedWaitMinutes: number;

  @Column({ type: 'text', nullable: true  , transformer : getEncryptionTransformer() })
  notes: string;

  @Column({ type: 'varchar', length: 100, nullable: true })
  serviceType: string;

  @Column({ type: 'boolean', default: false })
  notificationSent: boolean;

  @Column({ type: 'varchar', length: 20, nullable: true })
  counterNumber: string;

  @CreateDateColumn({ type: 'timestamptz' })
  createdAt: Date;

  @UpdateDateColumn({ type: 'timestamptz' })
  updatedAt: Date;
}
