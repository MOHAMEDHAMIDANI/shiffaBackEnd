import { Entity, PrimaryGeneratedColumn, Column } from 'typeorm';

@Entity('otp')
export class OtpEntity {
  @PrimaryGeneratedColumn()
  id: number;
  // Add your columns here
}
