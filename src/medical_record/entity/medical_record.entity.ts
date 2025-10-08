import { Entity, PrimaryGeneratedColumn, Column } from 'typeorm';

@Entity('medical_record')
export class MedicalRecordEntity {
  @PrimaryGeneratedColumn()
  id: number;
  // Add your columns here
}
