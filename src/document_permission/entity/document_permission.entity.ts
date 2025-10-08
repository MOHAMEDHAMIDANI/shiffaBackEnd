import { Entity, PrimaryGeneratedColumn, Column } from 'typeorm';

@Entity('document_permission')
export class DocumentPermissionEntity {
  @PrimaryGeneratedColumn()
  id: number;
  // Add your columns here
}
