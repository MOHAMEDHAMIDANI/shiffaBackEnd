import { Entity, PrimaryGeneratedColumn, Column } from 'typeorm';

@Entity('search')
export class SearchEntity {
  @PrimaryGeneratedColumn()
  id: number;
  // Add your columns here
}
