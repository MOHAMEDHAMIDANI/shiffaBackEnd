import { permission_type, uploader_type } from 'src/common/enum/all.enum';
import { MedicalDocumentEntity } from 'src/medical_document/entity/medical_document.entity';
import { UserEntity } from 'src/user/entity/user.entity';
import { Entity, PrimaryGeneratedColumn, Column, ManyToOne, JoinColumn, CreateDateColumn, Index } from 'typeorm';

@Entity('document_permission')
export class DocumentPermissionEntity {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @ManyToOne(() => MedicalDocumentEntity, { nullable: true })
  @JoinColumn({ name: 'document_id' })
  document: MedicalDocumentEntity;

  @Column({ name: 'document_id', nullable: true })
  @Index()
  documentId: string;

  @Column({ type: 'uuid' })
  @Index()
  granteeId: string;

  @Column({ type: 'enum', enum: uploader_type })
  granteeType: uploader_type;

  @Column({ type: 'enum', enum: permission_type })
  permission: permission_type;

  @CreateDateColumn({ type: 'timestamptz' })
  grantedAt: Date;

  @Column({ type: 'timestamptz' })
  @Index()
  expiresAt: Date;

  @ManyToOne(() => UserEntity)
  @JoinColumn({ name: 'granted_by' })
  grantedBy: UserEntity;

  @Column({ name: 'granted_by' })
  @Index()
  grantedById: string;

  @Column({ type: 'timestamptz', nullable: true })
  revokedAt: Date;

  @Column({ type: 'text', nullable: true })
  revokeReason: string;

  @Column({ type: 'boolean', default: true })
  @Index()
  isActive: boolean;
}