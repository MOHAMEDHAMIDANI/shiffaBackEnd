import { ClinicEntity } from 'src/clinic/entity/clinic.entity';
import { DoctorEntity } from 'src/doctor/entity/doctor.entity';
import { UserEntity } from 'src/user/entity/user.entity';
import { Entity, PrimaryGeneratedColumn, Column, ManyToOne, JoinColumn, CreateDateColumn, UpdateDateColumn, Index } from 'typeorm';

@Entity('clinic_queue')
export class ClinicQueueEntity {
    @PrimaryGeneratedColumn('uuid')
    id: string;

    @ManyToOne(() => ClinicEntity)
    @JoinColumn({ name: 'clinic_id' })
    clinic: ClinicEntity;

    @Column({ name: 'clinic_id' })
    @Index()
    clinicId: string;

    @ManyToOne(() => DoctorEntity, { nullable: true })
    @JoinColumn({ name: 'doctor_id' })
    doctor: DoctorEntity;

    @Column({ name: 'doctor_id', nullable: true })
    doctorId: string;

    @ManyToOne(() => UserEntity, { nullable: true })
    @JoinColumn({ name: 'user_id' })
    user: UserEntity;

    @Column({ name: 'user_id', nullable: true })
    userId: string;

    @Column({ type: 'varchar', length: 100, nullable: true })
    patientName: string; // For walk-in patients without user account

    @Column({ type: 'varchar', length: 20, nullable: true })
    patientPhone: string;

    @Column({ type: 'int' })
    ticketNumber: number;

    @Column({ type: 'varchar', length: 50, default: 'PENDING' })
    status: string; // PENDING, IN_PROGRESS, COMPLETED, CANCELLED

    @Column({ type: 'varchar', length: 20, default: 'WALK_IN' })
    queueType: string; // WALK_IN, ONLINE, PHONE

    @Column({ type: 'text', nullable: true })
    reason: string;

    @Column({ type: 'int', default: 1 })
    priority: number; // 1-5, 1 being highest priority

    @Column({ type: 'timestamptz', nullable: true })
    calledAt: Date;

    @Column({ type: 'timestamptz', nullable: true })
    completedAt: Date;

    @Column({ type: 'int', nullable: true })
    estimatedWaitTime: number; // in minutes

    @CreateDateColumn({ type: 'timestamptz' })
    createdAt: Date;

    @UpdateDateColumn({ type: 'timestamptz' })
    updatedAt: Date;
}