import { MessageType, ParticipantType } from 'src/common/enum/all.enum';
import {
  Column,
  CreateDateColumn,
  Entity,
  JoinColumn,
  ManyToOne,
  PrimaryGeneratedColumn,
  Index,
} from 'typeorm';
import { ConversationEntity } from './conversation.entity';
import { getEncryptionTransformer } from 'src/encryption/encryption-transformer.factory';

@Entity('message')
@Index(['conversationId', 'sentAt'])
@Index(['senderId', 'senderType'])
@Index(['isDeleted', 'sentAt'])
export class MessageEntity {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @ManyToOne(() => ConversationEntity)
  @JoinColumn({ name: 'conversation_id' })
  conversation: ConversationEntity;

  @Column({ name: 'conversation_id' })
  conversationId: string;

  // Polymorphic sender
  @Column({ type: 'uuid' })
  senderId: string;

  @Column({ type: 'enum', enum: ParticipantType })
  senderType: ParticipantType;

  @Column({ type: 'text', transformer: getEncryptionTransformer() })
  content: string;

  @Column({ type: 'enum', enum: MessageType, default: MessageType.TEXT })
  messageType: MessageType;

  // File attachments
  @Column({
    type: 'json',
    nullable: true,
    transformer: getEncryptionTransformer(),
  })
  attachments: Array<{
    id: string;
    url: string;
    fileName: string;
    fileSize: number;
    mimeType: string;
    thumbnailUrl?: string;
    uploadedBy: string;
    uploadedAt: string;
    isDicom?: boolean;
    medicalDocumentId?: string;
  }>;

  @Column({
    type: 'json',
    nullable: true,
    transformer: getEncryptionTransformer(),
  })
  voiceData: {
    url: string;
    duration: number;
    waveform?: number[];
    fileSize: number;
    mimeType: string;
    transcription?: string;
  };

  @Column({
    type: 'json',
    nullable: true,
    transformer: getEncryptionTransformer(),
  })
  mentions: Array<{
    userId: string;
    userName: string;
    offset: number;
    length: number;
  }>;

  // Reply functionality
  @ManyToOne(() => MessageEntity, { nullable: true })
  @JoinColumn({ name: 'reply_to_id' })
  replyTo: MessageEntity;

  @Column({ name: 'reply_to_id', nullable: true })
  replyToId: string;

  @Column({ type: 'boolean', default: false })
  isEdited: boolean;

  @Column({ type: 'boolean', default: false })
  isDeleted: boolean;

  @Column({ type: 'boolean', default: false })
  isPinned: boolean;

  @Column({ type: 'uuid', nullable: true })
  forwardedFromMessageId: string;

  @Column({ type: 'uuid', nullable: true })
  forwardedFromConversationId: string;

  @Column({ type: 'boolean', default: false })
  isSystemMessage: boolean;

  @Column({ type: 'json', nullable: true })
  systemMessageData: {
    action?: string;
    affectedUserId?: string;
    affectedUserType?: string;
    metadata?: any;
  };

  @Column({ type: 'json', nullable: true })
  reactions: Array<{
    emoji: string;
    userId: string;
    userType: string;
    reactedAt: string;
  }>;

  @Column({ type: 'integer', default: 0 })
  readByCount: number;

  @Column({ type: 'inet', nullable: true })
  senderIpAddress: string;

  @Column({ type: 'text', nullable: true })
  deviceInfo: string;

  @CreateDateColumn({ type: 'timestamptz' })
  sentAt: Date;

  @Column({ type: 'timestamptz', nullable: true })
  editedAt: Date;

  @Column({ type: 'timestamptz', nullable: true })
  deletedAt: Date;

  @Column({ type: 'uuid', nullable: true })
  deletedBy: string;
}
