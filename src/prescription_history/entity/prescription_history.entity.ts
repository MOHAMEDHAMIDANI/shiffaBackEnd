import { Entity, PrimaryGeneratedColumn, Column } from 'typeorm';

@Entity('prescription_history')
export class PrescriptionHistoryEntity {
  @PrimaryGeneratedColumn()
  id: number;
  // Add your columns here
}
