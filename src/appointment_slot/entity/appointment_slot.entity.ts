import { Entity, PrimaryGeneratedColumn, Column } from 'typeorm';

@Entity('appointment_slot')
export class AppointmentSlotEntity {
  @PrimaryGeneratedColumn()
  id: number;
  // Add your columns here
}
