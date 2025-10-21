import { AppointmentSlotEntity } from 'src/appointment_slot/entity/appointment_slot.entity';
import { ClinicEntity } from 'src/clinic/entity/clinic.entity';
import { appointment_status } from 'src/common/enum/all.enum';
import { DoctorEntity } from 'src/doctor/entity/doctor.entity';
import { UserEntity } from 'src/user/entity/user.entity';
import { Entity, PrimaryGeneratedColumn, Column, ManyToOne, JoinColumn, CreateDateColumn, UpdateDateColumn, Index, OneToOne } from 'typeorm';

@Entity('appointment')
export class AppointmentEntity {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @OneToOne(() => AppointmentSlotEntity)
  @JoinColumn({ name: 'slot_id' })
  slot: AppointmentSlotEntity;

  @Column({ name: 'slot_id', unique: true })
  @Index()
  slotId: string;

  @ManyToOne(() => UserEntity)
  @JoinColumn({ name: 'user_id' })
  user: UserEntity;

  @Column({ name: 'user_id' })
  @Index()
  userId: string;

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

  @Column({ type: 'enum', enum: appointment_status, default: appointment_status.PENDING })
  @Index()
  status: appointment_status;

  @Column({ type: 'timestamptz', nullable: true })
  statusChangedAt: Date;

  @Column({ type: 'text', nullable: true })
  notes: string;

  @Column({ type: 'text', nullable: true })
  symptoms: string;

  @Column({ type: 'varchar', length: 50 })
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

  @Column({ type: 'text', nullable: true })
  insuranceDetails: string;

  @Column({ type: 'varchar', length: 20, default: 'ONLINE' })
  bookingSource: string; // ONLINE, WALK_IN, PHONE

  @Column({ type: 'int', default: 1 })
  queueNumber: number;

  @Column({ type: 'boolean', default: false })
  isRecurring: boolean;

  @Column({ type: 'uuid', nullable: true })
  recurringPatternId: string;

  @CreateDateColumn({ type: 'timestamptz' })
  createdAt: Date;

  @UpdateDateColumn({ type: 'timestamptz' })
  updatedAt: Date;
}