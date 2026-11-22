import { permission_type, uploader_type } from 'src/common/enum/all.enum';
import { MedicalDocumentEntity } from 'src/medical_document/entity/medical_document.entity';
import { UserEntity } from 'src/user/entity/user.entity';
import {
  Entity,
  PrimaryGeneratedColumn,
  Column,
  ManyToOne,
  JoinColumn,
  CreateDateColumn,
  Index,
} from 'typeorm';

@Entity('document_permission')
@Index(['granteeId', 'isActive'])
@Index(['documentId', 'isActive'])
@Index(['expiresAt'])
@Index(['patientId'])
@Index(['delegatedFrom'])
export class DocumentPermissionEntity {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @ManyToOne(() => MedicalDocumentEntity, { nullable: true })
  @JoinColumn({ name: 'document_id' })
  document: MedicalDocumentEntity;

  @Column({ name: 'document_id', nullable: true })
  documentId: string;

  @Column({ type: 'uuid' })
  granteeId: string;

  @Column({ type: 'enum', enum: uploader_type })
  granteeType: uploader_type;

  @Column({ type: 'enum', enum: permission_type })
  permission: permission_type;

  @CreateDateColumn({ type: 'timestamptz' })
  grantedAt: Date;

  @Column({ type: 'timestamptz' })
  expiresAt: Date;

  @ManyToOne(() => UserEntity)
  @JoinColumn({ name: 'granted_by' })
  grantedBy: UserEntity;

  @Column({ name: 'granted_by' })
  grantedById: string;

  @Column({ type: 'timestamptz', nullable: true })
  revokedAt: Date;

  @Column({ type: 'text', nullable: true })
  revokeReason: string;

  /** Who revoked it (the grantor column is never overwritten on revoke). */
  @Column({ type: 'uuid', nullable: true })
  revokedById: string | null;

  /** Set by the expiry job. Expired ≠ revoked: expiry must not block fallback access. */
  @Column({ type: 'timestamptz', nullable: true })
  expiredAt: Date | null;

  @Column({ type: 'boolean', default: true })
  isActive: boolean;

  @Column({ type: 'uuid', nullable: true })
  patientId: string | null;

  @Column({ type: 'boolean', default: false })
  patientConsentObtained: boolean;

  @Column({ type: 'timestamptz', nullable: true })
  patientConsentDate: Date;

  @Column({ type: 'text', nullable: true })
  consentDocumentId: string;

  @Column({ type: 'text', nullable: true })
  purpose: string;

  @Column({ type: 'boolean', default: false })
  canDelegate: boolean;

  @Column({ type: 'uuid', nullable: true })
  delegatedFrom: string;

  @Column({ type: 'integer', default: 0 })
  delegationLevel: number;

  @Column({ type: 'integer', nullable: true })
  maxDelegationDepth: number;

  @Column({ type: 'text', array: true, nullable: true })
  allowedActions: string[];

  @Column({ type: 'text', nullable: true })
  watermarkToken: string;

  @Column({ type: 'boolean', default: true })
  requiresEncryption: boolean;

  @Column({ type: 'boolean', default: false })
  requireMfa: boolean;

  @Column({ type: 'boolean', default: false })
  requireDeviceVerification: boolean;

  @Column({ type: 'boolean', default: true })
  notifyOnAccess: boolean;

  @Column({ type: 'boolean', default: true })
  notifyPatientOnGrant: boolean;

  @Column({ type: 'text', nullable: true })
  legalBasis: string;

  @Column({ type: 'json', nullable: true })
  metadata: {
    requestTicketId?: string;
    approvalWorkflowId?: string;
    complianceFlags?: string[];
    emergencyAccessId?: string;
  };
}
