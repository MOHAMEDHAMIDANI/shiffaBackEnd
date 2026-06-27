import {
  Entity,
  PrimaryGeneratedColumn,
  Column,
  CreateDateColumn,
  Index,
  ManyToOne,
  JoinColumn,
} from 'typeorm';
import { MedicalDocumentEntity } from 'src/medical_document/entity/medical_document.entity';

@Entity('document_access_log')
@Index(['documentId', 'accessedAt'])
@Index(['accessedBy', 'accessedAt'])
@Index(['wasAuthorized', 'accessedAt'])
export class DocumentAccessLogEntity {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column({ type: 'uuid' })
  documentId: string;

  @ManyToOne(() => MedicalDocumentEntity, { nullable: true, eager: false })
  @JoinColumn({ name: 'documentId' })
  document: MedicalDocumentEntity;

  @Column({ type: 'uuid' })
  accessedBy: string;

  @Column({ type: 'uuid', nullable: true })
  permissionId: string;

  @Column({
    type: 'enum',
    enum: ['VIEW', 'DOWNLOAD', 'PRINT', 'SHARE', 'EDIT', 'DELETE', 'EXPORT'],
  })
  accessType:
    | 'VIEW'
    | 'DOWNLOAD'
    | 'PRINT'
    | 'SHARE'
    | 'EDIT'
    | 'DELETE'
    | 'EXPORT';

  @CreateDateColumn({ type: 'timestamptz' })
  accessedAt: Date;

  @Column({ type: 'inet' })
  ipAddress: string;

  @Column({ type: 'text', nullable: true })
  userAgent: string;

  @Column({ type: 'text', nullable: true })
  deviceId: string;

  @Column({ type: 'text', nullable: true })
  location: string;

  @Column({ type: 'boolean', default: true })
  wasAuthorized: boolean;

  @Column({ type: 'text', nullable: true })
  denialReason: string;

  @Column({ type: 'integer', nullable: true })
  durationSeconds: number;

  @Column({ type: 'integer', nullable: true })
  pageCount: number;

  @Column({ type: 'boolean', default: false })
  wasWatermarked: boolean;

  @Column({ type: 'text', nullable: true })
  watermarkToken: string;

  @Column({ type: 'json', nullable: true })
  additionalContext: {
    referrer?: string;
    sessionId?: string;
    mfaVerified?: boolean;
    riskScore?: number;
  };
}
