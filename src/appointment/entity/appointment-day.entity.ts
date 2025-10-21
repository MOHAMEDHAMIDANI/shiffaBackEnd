import { AppointmentSlotEntity } from 'src/appointment_slot/entity/appointment_slot.entity';
import { ClinicEntity } from 'src/clinic/entity/clinic.entity';
import { DoctorEntity } from 'src/doctor/entity/doctor.entity';
import { Entity, PrimaryGeneratedColumn, Column, ManyToOne, JoinColumn, CreateDateColumn, UpdateDateColumn, Index, OneToMany } from 'typeorm';

@Entity('appointment_day')
@Index(['clinicId', 'doctorId', 'date'], { unique: true })
export class AppointmentDayEntity {
    @PrimaryGeneratedColumn('uuid')
    id: string;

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
    breaks: any; // { start: "12:00", end: "13:00", reason: "Lunch break" }

    @CreateDateColumn({ type: 'timestamptz' })
    createdAt: Date;

    @UpdateDateColumn({ type: 'timestamptz' })
    updatedAt: Date;

    @OneToMany(() => AppointmentSlotEntity, slot => slot.appointmentDay)
    slots: AppointmentSlotEntity[];
}