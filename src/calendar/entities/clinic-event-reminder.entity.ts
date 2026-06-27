import {
  Entity,
  PrimaryGeneratedColumn,
  Column,
  ManyToOne,
  JoinColumn,
} from 'typeorm';
import { ClinicEvent } from './clinic-event.entity';

export enum ReminderMethod {
  POPUP = 'popup',
  EMAIL = 'email',
}

@Entity('clinic_event_reminders')
export class ClinicEventReminder {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column({ type: 'int', name: 'offset_min' })
  offsetMin: number;

  @Column({ type: 'enum', enum: ReminderMethod, default: ReminderMethod.POPUP })
  method: ReminderMethod;

  @Column({ type: 'boolean', name: 'reminder_sent', default: false })
  reminderSent: boolean;

  @ManyToOne(() => ClinicEvent, (event) => event.reminders, {
    onDelete: 'CASCADE',
  })
  @JoinColumn({ name: 'event_id' })
  event: ClinicEvent;
}
