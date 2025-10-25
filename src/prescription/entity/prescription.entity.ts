import { AppointmentEntity } from 'src/appointment/entity/appointment.entity';
import { ClinicEntity } from 'src/clinic/entity/clinic.entity';
import { prescription_status } from 'src/common/enum/all.enum';
import { DoctorEntity } from 'src/doctor/entity/doctor.entity';
import { PrescriptionItemEntity } from 'src/prescription_item/entity/prescription_item.entity';
import { UserEntity } from 'src/user/entity/user.entity';
import { Entity, PrimaryGeneratedColumn, Column, OneToMany, CreateDateColumn, UpdateDateColumn, Index, JoinColumn, ManyToOne } from 'typeorm';

@Entity('prescription')
export class PrescriptionEntity {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @ManyToOne(() => UserEntity)
  @JoinColumn({ name: 'user_id' })
  user: UserEntity;

  @Column({ name: 'user_id' })
  @Index()
  userId: string;

  @ManyToOne(() => DoctorEntity)
  @JoinColumn({ name: 'doctor_id' })
  doctor: DoctorEntity;

  @Column({ name: 'doctor_id' })
  @Index()
  doctorId: string;

  @ManyToOne(() => ClinicEntity)
  @JoinColumn({ name: 'clinic_id' })
  clinic: ClinicEntity;

  @Column({ name: 'clinic_id' })
  @Index()
  clinicId: string;

  @ManyToOne(() => AppointmentEntity, { nullable: true })
  @JoinColumn({ name: 'appointment_id' })
  appointment: AppointmentEntity;

  @Column({ name: 'appointment_id', nullable: true })
  @Index()
  appointmentId: string;

  @Column({ type: 'varchar', length: 100, unique: true })
  @Index()
  prescriptionNumber: string;

  @Column({ type: 'date' })
  @Index()
  prescriptionDate: Date;

  @Column({ type: 'date', nullable: true })
  expiryDate: Date;

  @Column({ type: 'enum', enum: prescription_status, default: prescription_status.ACTIVE })
  @Index()
  status: prescription_status;

  @Column({ type: 'text', nullable: true })
  diagnosis: string;

  @Column({ type: 'text', nullable: true })
  notes: string;

  @Column({ type: 'text', nullable: true })
  allergies: string;

  @Column({ type: 'int', nullable: true })
  refillsAllowed: number;

  @Column({ type: 'int', default: 0 })
  refillsUsed: number;

  @Column({ type: 'boolean', default: false })
  isElectronic: boolean;

  @Column({ type: 'text', nullable: true })
  qrCode: string;

  @Column({ type: 'text', nullable: true })
  digitalSignature: string;

  @Column({ type: 'boolean', default: false })
  isPrinted: boolean;

  @Column({ type: 'timestamptz', nullable: true })
  printedAt: Date;

  @Column({ type: 'boolean', default: false })
  isDispensed: boolean;

  @Column({ type: 'timestamptz', nullable: true })
  dispensedAt: Date;

  @Column({ type: 'varchar', length: 200, nullable: true })
  dispensedBy: string;

  @OneToMany(() => PrescriptionItemEntity, item => item.prescription)
  items: PrescriptionItemEntity[];

  @CreateDateColumn({ type: 'timestamptz' })
  createdAt: Date;

  @UpdateDateColumn({ type: 'timestamptz' })
  updatedAt: Date;
}
