import { ClinicEntity } from 'src/clinic/entity/clinic.entity';
import { DoctorEntity } from 'src/doctor/entity/doctor.entity';
import { Entity, PrimaryGeneratedColumn, Column, ManyToOne, JoinColumn, CreateDateColumn, UpdateDateColumn, Index } from 'typeorm';

@Entity('doctor_availability')
@Index(['doctorId', 'clinicId', 'dayOfWeek'], { unique: true })
export class DoctorAvailabilityEntity {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @ManyToOne(() => DoctorEntity)
  @JoinColumn({ name: 'doctor_id' })
  doctor: DoctorEntity;

  @Column({ name: 'doctor_id' })
  @Index()
  doctorId: string;

  @ManyToOne(() => ClinicEntity, { nullable: true })
  @JoinColumn({ name: 'clinic_id' })
  clinic: ClinicEntity;

  @Column({ name: 'clinic_id', nullable: true })
  @Index()
  clinicId: string;

  @Column({ type: 'int' })
  dayOfWeek: number; 
  
  @Column({ type: 'time' })
  startTime: string;

  @Column({ type: 'time' })
  endTime: string;

  @Column({ type: 'boolean', default: true })
  isAvailable: boolean;

  @Column({ type: 'interval', default: '30 minutes' })
  slotDuration: string;

  @Column({ type: 'int', default: 1 })
  maxPatientsPerSlot: number;

  @Column({ type: 'json', nullable: true })
  breaks: any; 

  @CreateDateColumn({ type: 'timestamptz' })
  createdAt: Date;

  @UpdateDateColumn({ type: 'timestamptz' })
  updatedAt: Date;
}