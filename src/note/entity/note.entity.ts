import { Entity, PrimaryGeneratedColumn, Column } from 'typeorm';

@Entity('note')
export class NoteEntity {
  @PrimaryGeneratedColumn()
  id: number;
  // Add your columns here
}
