import { Entity, PrimaryGeneratedColumn, Column } from 'typeorm';

@Entity('clinic_medication_stock')
export class ClinicMedicationStockEntity {
  @PrimaryGeneratedColumn()
  id: number;
  // Add your columns here
}
