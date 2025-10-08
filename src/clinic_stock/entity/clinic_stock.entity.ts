import { Entity, PrimaryGeneratedColumn, Column } from 'typeorm';

@Entity('clinic_stock')
export class ClinicStockEntity {
  @PrimaryGeneratedColumn()
  id: number;
  // Add your columns here
}
