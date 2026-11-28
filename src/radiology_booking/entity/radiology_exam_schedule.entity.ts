import { Column, CreateDateColumn, Entity, PrimaryGeneratedColumn } from 'typeorm';

/**
 * Department opening hours for one modality on one weekday. The department
 * (not a room, not a doctor) owns bookings: `parallelCapacity` exams of this
 * modality can run at the same time (number of machines).
 */
@Entity('radiology_exam_schedule')
export class RadiologyExamScheduleEntity {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column({ type: 'uuid', name: 'clinic_id' })
  clinicId: string;

  @Column({ type: 'varchar', length: 30 })
  modality: string;

  /** 0 = Sunday ... 6 = Saturday (JS Date.getDay()). */
  /** Hours for one exam only (null = every exam of the modality). */
  @Column({ type: 'uuid', name: 'exam_id', nullable: true })
  examId: string | null;

  @Column({ type: 'smallint', name: 'day_of_week' })
  dayOfWeek: number;

  /** "HH:MM" local time */
  @Column({ type: 'varchar', length: 5, name: 'open_time' })
  openTime: string;

  @Column({ type: 'varchar', length: 5, name: 'close_time' })
  closeTime: string;

  @Column({ type: 'int', name: 'parallel_capacity', default: 1 })
  parallelCapacity: number;

  @CreateDateColumn({ type: 'timestamptz', name: 'created_at' })
  createdAt: Date;
}
