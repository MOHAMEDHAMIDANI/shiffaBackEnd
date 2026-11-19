import { PatientEntity } from 'src/patient/entity/patient.entity';
import { AppointmentSlotEntity } from 'src/appointment/entity/appointment_slot.entity';
import { ClinicEntity } from 'src/clinic/entity/clinic.entity';
import { appointment_status } from 'src/common/enum/all.enum';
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
  OneToOne,
  Index,
} from 'typeorm';
import { RecurringAppointmentEntity } from './recurring-appointment.entity';
import { getEncryptionTransformer } from 'src/encryption/encryption-transformer.factory';

@Index(['clinicId', 'status'])
@Index(['doctorId', 'status'])
@Index(['userId', 'status'])
@Index(['clinicId', 'createdAt'])
@Index(['doctorId', 'createdAt'])
@Index(['slotId'], {
  unique: true,
  where: '"status" != \'CANCELLED\' AND "status" != \'NO_SHOW\'',
})
@Entity('appointment')
export class AppointmentEntity {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @ManyToOne(() => AppointmentSlotEntity)
  @JoinColumn({ name: 'slot_id' })
  slot: AppointmentSlotEntity;

  @Column({ name: 'slot_id', type: 'uuid', nullable: true })
  slotId: string;

  @ManyToOne(() => UserEntity, { nullable: true })
  @JoinColumn({ name: 'user_id' })
  user: UserEntity;

  @Index()
  @Column({ name: 'user_id', type: 'uuid', nullable: true })
  userId: string;

  // For guest/walk-in bookings (no user account)
  @Column({
    type: 'varchar',
    transformer: getEncryptionTransformer(),
    nullable: true,
  })
  guestName: string;

  @Column({
    type: 'varchar',
    transformer: getEncryptionTransformer(),
    nullable: true,
  })
  guestPhone: string;

  // Date de naissance du patient (pour guest ou user)
  @Column({ name: 'date_naissance', type: 'date', nullable: true })
  dateNaissance: Date;

  @ManyToOne(() => ClinicEntity)
  @JoinColumn({ name: 'clinic_id' })
  clinic: ClinicEntity;

  @Index()
  @Column({ name: 'clinic_id', type: 'uuid', nullable: true })
  clinicId: string;

  @ManyToOne(() => DoctorEntity, { nullable: true })
  @JoinColumn({ name: 'doctor_id' })
  doctor: DoctorEntity;

  @Index()
  @Column({ name: 'doctor_id', type: 'uuid', nullable: true })
  doctorId: string;

  /** Patient record (resolved from account, phone + name, or created) — the consultation opens on it. */
  @ManyToOne(() => PatientEntity, { nullable: true, onDelete: 'SET NULL' })
  @JoinColumn({ name: 'patient_id' })
  patient: PatientEntity | null;

  @Column({ name: 'patient_id', type: 'uuid', nullable: true })
  patientId: string | null;


  @Column({
    type: 'enum',
    enum: appointment_status,
    default: appointment_status.PENDING,
  })
  status: appointment_status;

  @Column({ type: 'timestamptz', nullable: true })
  statusChangedAt: Date;

  @Column({
    type: 'text',
    transformer: getEncryptionTransformer(),
    nullable: true,
  })
  notes: string;

  @Column({
    type: 'text',
    transformer: getEncryptionTransformer(),
    nullable: true,
  })
  symptoms: string;

  @Column({ type: 'varchar', nullable: true })
  appointmentType: string;

  @Column({ type: 'decimal', precision: 10, scale: 2, nullable: true })
  price: number;

  @Column({ type: 'boolean', default: false })
  hasNotes: boolean;

  @Column({ type: 'boolean', default: false })
  hasDocuments: boolean;

  @Column({ type: 'int', default: 0 })
  documentCount: number;

  @Column({ type: 'boolean', default: false })
  reminderSent: boolean;

  @Column({
    type: 'text',
    transformer: getEncryptionTransformer(),
    nullable: true,
  })
  insuranceDetails: string;

  @Column({ type: 'varchar', length: 20, default: 'ONLINE' })
  bookingSource: string;

  @Column({ type: 'int', default: 1 })
  queueNumber: number;

  @Column({ type: 'uuid', nullable: true })
  recurringPatternId: string;

  @CreateDateColumn({ type: 'timestamptz' })
  createdAt: Date;

  @UpdateDateColumn({ type: 'timestamptz' })
  updatedAt: Date;

  @ManyToOne(
    () => RecurringAppointmentEntity,
    (series) => series.appointments,
    { nullable: true },
  )
  @JoinColumn({ name: 'recurring_appointment_id' })
  recurringAppointment: RecurringAppointmentEntity;

  @Column({ name: 'recurring_appointment_id', type: 'uuid', nullable: true })
  recurringAppointmentId: string;

  @Column({ type: 'int', nullable: true })
  occurrenceNumber: number;

  @Column({ type: 'date', nullable: true })
  originalScheduledDate: Date;

  @Column({ type: 'boolean', default: false })
  isRescheduled: boolean;

  @Column({ type: 'text', nullable: true })
  rescheduledReason: string;

  @Column({ type: 'boolean', default: false })
  isRecurring: boolean;

  @Column({ type: 'uuid', nullable: true })
  queueTicketId: string;
}
