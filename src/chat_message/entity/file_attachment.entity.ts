import {
  Column,
  CreateDateColumn,
  Entity,
  JoinColumn,
  ManyToOne,
  PrimaryGeneratedColumn,
  Index,
} from 'typeorm';
import { MessageEntity } from './message.entity';
import { ConversationEntity } from './conversation.entity';
import { getEncryptionTransformer } from 'src/encryption/encryption-transformer.factory';

@Entity('file_attachment')
@Index(['messageId', 'uploadedBy'])
@Index(['conversationId', 'uploadedAt'])
@Index(['fileType', 'uploadedAt'])
export class FileAttachmentEntity {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @ManyToOne(() => MessageEntity)
  @JoinColumn({ name: 'message_id' })
  message: MessageEntity;

  /** Null until the message that carries the upload is sent. */
  @Column({ name: 'message_id', type: 'uuid', nullable: true })
  messageId: string | null;

  @ManyToOne(() => ConversationEntity)
  @JoinColumn({ name: 'conversation_id' })
  conversation: ConversationEntity;

  @Column({ name: 'conversation_id' })
  conversationId: string;

  @Column({ type: 'uuid' })
  uploadedBy: string;

  @Column({ type: 'varchar', length: 50 })
  uploadedByType: string;

  @Column({ type: 'text', transformer: getEncryptionTransformer() })
  fileUrl: string;

  @Column({ type: 'text', transformer: getEncryptionTransformer() })
  fileName: string;

  @Column({ type: 'varchar', length: 100 })
  originalFileName: string;

  @Column({ type: 'bigint' })
  fileSizeBytes: number;

  @Column({ type: 'varchar', length: 100 })
  mimeType: string;

  @Column({ type: 'varchar', length: 20 })
  fileType: string;

  @Column({ type: 'text', nullable: true })
  thumbnailUrl: string;

  @Column({ type: 'integer', nullable: true })
  width: number;

  @Column({ type: 'integer', nullable: true })
  height: number;

  @Column({ type: 'integer', nullable: true })
  durationSeconds: number;

  @Column({ type: 'boolean', default: false })
  isScanned: boolean;

  @Column({ type: 'boolean', default: false })
  isMedicalRecord: boolean;

  @Column({ type: 'text', nullable: true })
  scanResult: string;

  @Column({ type: 'varchar', length: 64, nullable: true })
  fileHash: string;

  @Column({ type: 'boolean', default: false })
  isEncrypted: boolean;

  @Column({ type: 'text', nullable: true })
  encryptionKeyId: string;

  /** AES-GCM metadata (iv, authTag, key version) of the stored object. */
  @Column({ type: 'jsonb', nullable: true })
  encryptionMetadata: Record<string, any> | null;

  @Column({ type: 'integer', default: 0 })
  downloadCount: number;

  @Column({ type: 'json', nullable: true })
  downloadHistory: Array<{
    userId: string;
    userType: string;
    downloadedAt: string;
    ipAddress: string;
  }>;

  @Column({ type: 'boolean', default: false })
  isDeleted: boolean;

  @Column({ type: 'timestamptz', nullable: true })
  deletedAt: Date;

  @Column({ type: 'uuid', nullable: true })
  deletedBy: string;

  @Column({ type: 'timestamptz', nullable: true })
  expiresAt: Date;

  @CreateDateColumn({ type: 'timestamptz' })
  uploadedAt: Date;
}
