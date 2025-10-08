import { Entity, PrimaryGeneratedColumn, Column } from 'typeorm';

@Entity('recurrence_pattern')
export class RecurrencePatternEntity {
  @PrimaryGeneratedColumn()
  id: number;
  // Add your columns here
}
