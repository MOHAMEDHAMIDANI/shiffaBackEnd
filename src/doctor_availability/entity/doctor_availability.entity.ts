import { Entity, PrimaryGeneratedColumn, Column } from 'typeorm';

@Entity('doctor_availability')
export class DoctorAvailabilityEntity {
  @PrimaryGeneratedColumn()
  id: number;
  // Add your columns here
}
