import { MessageType, ParticipantType } from 'src/common/enum/all.enum';
import {
  Column,
  CreateDateColumn,
  Entity,
  JoinColumn,
  ManyToOne,
  PrimaryGeneratedColumn,
} from 'typeorm';
import { ConversationEntity } from './conversation.entity';
import { getEncryptionTransformer } from 'src/encryption/encryption-transformer.factory';

@Entity('message')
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

  @Column({ type: 'text' , transformer: getEncryptionTransformer() })
  content: string;

  @Column({ type: 'enum', enum: MessageType, default: MessageType.TEXT })
  messageType: MessageType;

  // File attachments
  @Column({ type: 'json', nullable: true , transformer: getEncryptionTransformer() })
  attachments: Array<{
    url: string;
    fileName: string;
    fileSize: number;
    mimeType: string;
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

  @CreateDateColumn({ type: 'timestamptz' })
  sentAt: Date;

  @Column({ type: 'timestamptz', nullable: true })
  editedAt: Date;

  @Column({ type: 'timestamptz', nullable: true })
  deletedAt: Date;
}
