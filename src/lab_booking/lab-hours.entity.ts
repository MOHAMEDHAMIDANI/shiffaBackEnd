import { Column, CreateDateColumn, Entity, PrimaryGeneratedColumn } from 'typeorm';

/**
 * Sampling hours of a lab on one weekday. The lab (not a doctor) owns bookings:
 * every `slotMinutes`, `parallelCapacity` patients can be booked (sampling chairs).
 */
@Entity('lab_hours')
export class LabHoursEntity {
  @PrimaryGeneratedColumn('uuid') id: string;
  @Column({ type: 'uuid', name: 'clinic_id' }) clinicId: string;
  /** 0 = Sunday ... 6 = Saturday (JS Date.getDay()). */
  @Column({ type: 'smallint', name: 'day_of_week' }) dayOfWeek: number;
  /** "HH:MM" local time */
  @Column({ type: 'varchar', length: 5, name: 'open_time' }) openTime: string;
  @Column({ type: 'varchar', length: 5, name: 'close_time' }) closeTime: string;
  @Column({ type: 'int', name: 'slot_minutes', default: 15 }) slotMinutes: number;
  @Column({ type: 'int', name: 'parallel_capacity', default: 2 }) parallelCapacity: number;
  @CreateDateColumn({ type: 'timestamptz', name: 'created_at' }) createdAt: Date;
}
