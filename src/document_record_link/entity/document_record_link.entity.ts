import { MedicalDocumentEntity } from 'src/medical_document/entity/medical_document.entity';
import { MedicalRecordEntity } from 'src/medical_record/entity/medical_record.entity';
import {
  Entity,
  PrimaryColumn,
  ManyToOne,
  JoinColumn,
  CreateDateColumn,
  Column,
} from 'typeorm';

@Entity('document_record_link')
export class DocumentRecordLinkEntity {
  @PrimaryColumn({ name: 'document_id' })
  documentId: string;

  @PrimaryColumn({ name: 'record_id' })
  recordId: string;

  @ManyToOne(() => MedicalDocumentEntity)
  @JoinColumn({ name: 'document_id' })
  document: MedicalDocumentEntity;

  @ManyToOne(() => MedicalRecordEntity)
  @JoinColumn({ name: 'record_id' })
  record: MedicalRecordEntity;

  @Column({ type: 'varchar', length: 100, nullable: true })
  relationshipType: string;

  @CreateDateColumn({ type: 'timestamptz' })
  createdAt: Date;
}
