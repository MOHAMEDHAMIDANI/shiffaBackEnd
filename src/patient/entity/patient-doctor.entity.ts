import {
    Entity,
    PrimaryGeneratedColumn,
    Column,
    ManyToOne,
    JoinColumn,
    CreateDateColumn,
    Index,
    Unique,
} from 'typeorm';
import { PatientEntity } from './patient.entity';
import { DoctorEntity } from 'src/doctor/entity/doctor.entity';

export enum PatientDoctorRelationship {
    PRIMARY = 'PRIMARY',
    REFERRING = 'REFERRING',
    TREATING = 'TREATING',
}

@Entity('patient_doctor')
@Unique(['patientId', 'doctorId', 'branchId']) // optional branchId
export class PatientDoctorEntity {
    @PrimaryGeneratedColumn('uuid')
    id: string;

    @ManyToOne(() => PatientEntity, { onDelete: 'CASCADE' })
    @JoinColumn({ name: 'patient_id' })
    patient: PatientEntity;
    @Column({ name: 'patient_id' })
    @Index()
    patientId: string;

    @ManyToOne(() => DoctorEntity, { onDelete: 'CASCADE' })
    @JoinColumn({ name: 'doctor_id' })
    doctor: DoctorEntity;
    @Column({ name: 'doctor_id' })
    @Index()
    doctorId: string;

    @Column({ type: 'enum', enum: PatientDoctorRelationship, nullable: true })
    relationship?: PatientDoctorRelationship;

    @Column({ name: 'branch_id', nullable: true })
    branchId?: string; // optional clinic branch context

    @Column({ type: 'boolean', default: true })
    isActive: boolean;

    @CreateDateColumn({ type: 'timestamptz' })
    linkedAt: Date;
}