import { Entity, PrimaryGeneratedColumn, Column } from 'typeorm';

@Entity('prescription_item')
export class PrescriptionItemEntity {
  @PrimaryGeneratedColumn()
  id: number;
  // Add your columns here
}
