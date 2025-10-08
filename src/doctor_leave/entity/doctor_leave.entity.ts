import { Entity, PrimaryGeneratedColumn, Column } from 'typeorm';

@Entity('doctor_leave')
export class DoctorLeaveEntity {
  @PrimaryGeneratedColumn()
  id: number;
  // Add your columns here
}
