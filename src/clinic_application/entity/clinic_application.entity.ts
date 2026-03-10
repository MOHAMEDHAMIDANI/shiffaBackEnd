import {
    Entity,
    PrimaryGeneratedColumn,
    Column,
    CreateDateColumn,
    UpdateDateColumn,
} from 'typeorm';

export enum ClinicApplicationStatus {
    PENDING = 'PENDING',
    APPROVED = 'APPROVED',
    REJECTED = 'REJECTED',
}

@Entity('clinic_applications')
export class ClinicApplication {
    @PrimaryGeneratedColumn('uuid')
    id: string;

    @Column({ type: 'varchar', length: 255 })
    clinicName: string;

    @Column({ type: 'varchar', length: 150 })
    licenseNumber: string;

    @Column({ type: 'int' })
    foundedYear: number;

    @Column({ type: 'int' })
    capacity: number;

    @Column({ type: 'text' })
    address: string;

    @Column({ type: 'varchar', length: 255 })
    contactName: string;

    @Column({ type: 'varchar', length: 20 })
    phone: string;

    @Column({ type: 'varchar', length: 255 })
    email: string;

    @Column('text', { array: true, default: [] })
    specialties: string[];

    @Column({ type: 'text', nullable: true })
    message?: string;

    @Column({
        type: 'enum',
        enum: ClinicApplicationStatus,
        default: ClinicApplicationStatus.PENDING,
    })
    status: ClinicApplicationStatus;

    @CreateDateColumn()
    createdAt: Date;

    @UpdateDateColumn()
    updatedAt: Date;
}
