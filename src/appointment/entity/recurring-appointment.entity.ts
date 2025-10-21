import { ClinicEntity } from 'src/clinic/entity/clinic.entity';
import { DoctorEntity } from 'src/doctor/entity/doctor.entity';
import { UserEntity } from 'src/user/entity/user.entity';
import { Entity, PrimaryGeneratedColumn, Column, ManyToOne, JoinColumn, CreateDateColumn, UpdateDateColumn, Index } from 'typeorm';
import { RecurringPatternEntity } from './recurring-pattern.entity';
@Entity('recurring_appointment')
export class RecurringAppointmentEntity {
    @PrimaryGeneratedColumn('uuid')
    id: string;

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

    @ManyToOne(() => RecurringPatternEntity)
    @JoinColumn({ name: 'pattern_id' })
    pattern: RecurringPatternEntity;

    @Column({ name: 'pattern_id' })
    patternId: string;

    @Column({ type: 'time' })
    startTime: string;

    @Column({ type: 'time' })
    endTime: string;

    @Column({ type: 'varchar', length: 50 })
    appointmentType: string;

    @Column({ type: 'text', nullable: true })
    notes: string;

    @Column({ type: 'date' })
    startDate: Date;

    @Column({ type: 'date', nullable: true })
    endDate: Date;

    @Column({ type: 'boolean', default: true })
    isActive: boolean;

    @CreateDateColumn({ type: 'timestamptz' })
    createdAt: Date;

    @UpdateDateColumn({ type: 'timestamptz' })
    updatedAt: Date;
}