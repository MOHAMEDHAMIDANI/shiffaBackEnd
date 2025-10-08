import { Entity, PrimaryGeneratedColumn, Column } from 'typeorm';

@Entity('prescription')
export class PrescriptionEntity {
  @PrimaryGeneratedColumn()
  id: number;
  // Add your columns here
}
