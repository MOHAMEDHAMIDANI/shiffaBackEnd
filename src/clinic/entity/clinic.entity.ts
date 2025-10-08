import { Entity, PrimaryGeneratedColumn, Column } from 'typeorm';

@Entity('clinic')
export class ClinicEntity {
  @PrimaryGeneratedColumn()
  id: number;
  // Add your columns here
}
