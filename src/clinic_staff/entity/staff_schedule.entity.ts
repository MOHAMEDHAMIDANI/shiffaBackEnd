import {
  Entity,
  PrimaryGeneratedColumn,
  Column,
  CreateDateColumn,
  UpdateDateColumn,
  ManyToOne,
  JoinColumn,
  Index,
} from 'typeorm';
import { ClinicStaffEntity } from './clinic_staff.entity';
import { DaysOfTheWeek } from 'src/common/enum/all.enum';

@Entity('staff_schedule')
@Index(['staffId', 'dayOfWeek'])
export class StaffScheduleEntity {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @ManyToOne(() => ClinicStaffEntity, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'staff_id' })
  staff: ClinicStaffEntity;

  @Index()
  @Column({ name: 'staff_id' })
  staffId: string;

  @Column({ type: 'enum', enum: DaysOfTheWeek })
  dayOfWeek: DaysOfTheWeek;

  @Column({ type: 'boolean', default: true })
  isWorkingDay: boolean;

  // Time format e.g. '08:00'
  @Column({ type: 'time', nullable: true })
  startTime: string;

  // Time format e.g. '17:00'
  @Column({ type: 'time', nullable: true })
  endTime: string;

  @Column({ type: 'time', nullable: true })
  breakStartTime: string;

  @Column({ type: 'time', nullable: true })
  breakEndTime: string;

  @CreateDateColumn({ type: 'timestamptz' })
  createdAt: Date;

  @UpdateDateColumn({ type: 'timestamptz' })
  updatedAt: Date;
}
