import { Entity, PrimaryGeneratedColumn, Column } from 'typeorm';

@Entity('medical_document')
export class MedicalDocumentEntity {
  @PrimaryGeneratedColumn()
  id: number;
  // Add your columns here
}
