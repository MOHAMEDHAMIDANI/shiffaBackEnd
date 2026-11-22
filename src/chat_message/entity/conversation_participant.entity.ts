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
import { ParticipantRole, ParticipantType } from 'src/common/enum/all.enum';

@Entity('conversation_participant')
// One row per user per conversation (a doctor who is also clinic owner is ONE member).
@Index('UQ_conversation_participant_user', ['conversationId', 'participantId'], { unique: true })
@Index(['participantId', 'participantType', 'isActive'])
export class ConversationParticipantEntity {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @ManyToOne(() => ConversationEntity)
  @JoinColumn({ name: 'conversation_id' })
  conversation: ConversationEntity;

  @Column({ name: 'conversation_id' })
  conversationId: string;

  // Polymorphic relationship
  @Column({ type: 'uuid' })
  participantId: string; // ID of User/Doctor/Admin

  @Column({ type: 'enum', enum: ParticipantType })
  participantType: ParticipantType;

  @Column({
    type: 'enum',
    enum: ParticipantRole,
    default: ParticipantRole.MEMBER,
  })
  role: ParticipantRole;

  // For typing indicators and presence
  @Column({ type: 'boolean', default: false })
  isTyping: boolean;

  @Column({ type: 'boolean', default: true })
  isActive: boolean; // Can be removed from conversation

  @Column({ type: 'timestamptz', nullable: true })
  lastReadAt: Date;

  @Column({ type: 'timestamptz', nullable: true })
  lastSeenAt: Date;

  @Column({ type: 'boolean', default: true })
  notificationsEnabled: boolean;

  @Column({ type: 'boolean', default: false })
  isPinned: boolean;

  @Column({ type: 'integer', default: 0 })
  pinnedOrder: number;

  @Column({ type: 'boolean', default: false })
  isMuted: boolean;

  @Column({ type: 'timestamptz', nullable: true })
  mutedUntil: Date;

  @Column({ type: 'integer', default: 0 })
  unreadCount: number;

  @Column({ type: 'boolean', default: false })
  isAutoAdded: boolean;

  @Column({ type: 'boolean', default: true })
  canLeave: boolean;

  @CreateDateColumn({ type: 'timestamptz' })
  joinedAt: Date;

  @Column({ type: 'timestamptz', nullable: true })
  leftAt: Date;
}
