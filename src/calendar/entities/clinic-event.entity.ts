import {
  Entity,
  PrimaryGeneratedColumn,
  Column,
  CreateDateColumn,
  UpdateDateColumn,
  ManyToOne,
  JoinColumn,
  OneToMany,
  Index,
} from 'typeorm';
import { UserEntity } from '../../user/entity/user.entity';
import { ClinicStaffEntity } from '../../clinic_staff/entity/clinic_staff.entity';
import { ClinicEventReminder } from './clinic-event-reminder.entity';

export enum ClinicEventType {
  APPOINTMENT = 'appointment',
  OPERATION = 'operation',
  MEETING = 'meeting',
  REMINDER = 'reminder',
  LEAVE = 'leave',
  OTHER = 'other',
}

@Entity('clinic_events')
@Index(['user', 'startAt', 'endAt'])
export class ClinicEvent {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column({ type: 'varchar', length: 200 })
  title: string;

  @Column({ type: 'text', nullable: true })
  description: string;

  @Column({
    type: 'enum',
    enum: ClinicEventType,
    default: ClinicEventType.OTHER,
  })
  type: ClinicEventType;

  @Column({ type: 'timestamptz', name: 'start_at' })
  startAt: Date;

  @Column({ type: 'timestamptz', name: 'end_at' })
  endAt: Date;

  @Column({ type: 'boolean', name: 'all_day', default: false })
  allDay: boolean;

  @Column({ type: 'varchar', length: 7, default: '#AFC5F7' })
  color: string;

  @Column({ type: 'varchar', length: 50, name: 'repeat_rule', default: 'none' })
  repeatRule: string;

  @Column({ type: 'uuid', name: 'repeat_group_id', nullable: true })
  repeatGroupId: string;

  @ManyToOne(() => UserEntity, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'user_id' })
  user: UserEntity;

  @ManyToOne(() => ClinicStaffEntity, { nullable: true, onDelete: 'SET NULL' })
  @JoinColumn({ name: 'created_by' })
  createdBy: ClinicStaffEntity;

  @OneToMany(() => ClinicEventReminder, (reminder) => reminder.event, {
    cascade: true,
    eager: true,
  })
  reminders: ClinicEventReminder[];

  @CreateDateColumn({ name: 'created_at', type: 'timestamptz' })
  createdAt: Date;

  @UpdateDateColumn({ name: 'updated_at', type: 'timestamptz' })
  updatedAt: Date;
}
