import { Entity, PrimaryGeneratedColumn, Column } from 'typeorm';

@Entity('medication_catalog')
export class MedicationCatalogEntity {
  @PrimaryGeneratedColumn()
  id: number;
  // Add your columns here
}
