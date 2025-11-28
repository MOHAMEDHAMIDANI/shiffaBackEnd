import { Entity, PrimaryGeneratedColumn, Column, CreateDateColumn, UpdateDateColumn, OneToMany } from 'typeorm';
import { RecurringAppointmentEntity } from './recurring-appointment.entity';
import { frequency_type } from 'src/common/enum/all.enum';

@Entity('recurring_pattern')
export class RecurringPatternEntity {
    @PrimaryGeneratedColumn('uuid')
    id: string;

    @Column({ type: 'enum', enum: frequency_type , default: frequency_type.WEEKLY }) 
    frequency: string;

    @Column({ type: 'int', default: 1 })
    interval: number;

    @Column({ type: 'int', nullable: true })
    count: number;

    @Column({ type: 'date', nullable: true })
    untilDate: Date;

    @Column({ type: 'int', array: true, default: () => "'{}'" }) // 0-6 for days of week (Sunday=0)
    daysOfWeek: number[];

    @Column({ type: 'date', nullable: true })
    startDate: Date;

    @Column({ type: 'date', nullable: true })
    endDate: Date;

    @Column({ type: 'int', nullable: true }) // Day of month
    dayOfMonth: number;

    @Column({ type: 'varchar', length: 50 })
    timezone: string;

    @Column({ type: 'boolean', default: true })
    isActive: boolean;

    @CreateDateColumn({ type: 'timestamptz' })
    createdAt: Date;

    @UpdateDateColumn({ type: 'timestamptz' })
    updatedAt: Date;

    @OneToMany(() => RecurringAppointmentEntity, recurringAppointment => recurringAppointment.pattern)
    recurringAppointments: RecurringAppointmentEntity[];
}