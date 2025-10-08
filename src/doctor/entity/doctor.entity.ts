import { Entity, PrimaryGeneratedColumn, Column } from 'typeorm';

@Entity('doctor')
export class DoctorEntity {
  @PrimaryGeneratedColumn()
  id: number;
  // Add your columns here
}
