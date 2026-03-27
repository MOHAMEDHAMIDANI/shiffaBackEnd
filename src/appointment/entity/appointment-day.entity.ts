import { AppointmentSlotEntity } from 'src/appointment/entity/appointment_slot.entity';
import { ClinicEntity } from 'src/clinic/entity/clinic.entity';
import { DoctorEntity } from 'src/doctor/entity/doctor.entity';
import {
  Entity,
  PrimaryGeneratedColumn,
  Column,
  ManyToOne,
  JoinColumn,
  CreateDateColumn,
  UpdateDateColumn,
  OneToMany,
  JoinTable,
  Unique,
  Index,
} from 'typeorm';

@Entity('appointment_day')
@Unique(['doctorId', 'clinicId', 'branchId', 'date'])
@Index(['doctorId', 'clinicId', 'branchId', 'date'])
export class AppointmentDayEntity {
  @PrimaryGeneratedColumn('uuid')
  id: string;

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

  @Column({ type: 'date' })
  date: Date;

  @Column({ type: 'time' })
  startTime: string;

  @Column({ type: 'time' })
  endTime: string;

  @Column({ type: 'interval', default: '30 minutes' })
  slotDuration: string;

  @Column({ type: 'int', default: 1 })
  maxPatientsPerSlot: number;

  @Column({ type: 'boolean', default: true })
  isActive: boolean;

  @Column({ type: 'json', nullable: true })
  breaks: any; 

  @CreateDateColumn({ type: 'timestamptz' })
  createdAt: Date;

  @UpdateDateColumn({ type: 'timestamptz' })
  updatedAt: Date;

  @OneToMany(() => AppointmentSlotEntity, (slot) => slot.appointmentDay)
  slots: AppointmentSlotEntity[];
}
