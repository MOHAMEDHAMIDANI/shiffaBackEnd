import { Entity, PrimaryGeneratedColumn, Column } from 'typeorm';

@Entity('document_record_link')
export class DocumentRecordLinkEntity {
  @PrimaryGeneratedColumn()
  id: number;
  // Add your columns here
}
