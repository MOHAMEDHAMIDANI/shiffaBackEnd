import { Entity, PrimaryGeneratedColumn, Column } from 'typeorm';

@Entity('event_series')
export class EventSeriesEntity {
  @PrimaryGeneratedColumn()
  id: number;
  // Add your columns here
}
