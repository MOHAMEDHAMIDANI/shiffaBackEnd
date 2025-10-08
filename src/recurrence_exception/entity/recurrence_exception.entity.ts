import { Entity, PrimaryGeneratedColumn, Column } from 'typeorm';

@Entity('recurrence_exception')
export class RecurrenceExceptionEntity {
  @PrimaryGeneratedColumn()
  id: number;
  // Add your columns here
}
