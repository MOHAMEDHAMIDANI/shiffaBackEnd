import { Entity, PrimaryGeneratedColumn, Column } from 'typeorm';

@Entity('event_series_recurrence')
export class EventSeriesRecurrenceEntity {
  @PrimaryGeneratedColumn()
  id: number;
  // Add your columns here
}
