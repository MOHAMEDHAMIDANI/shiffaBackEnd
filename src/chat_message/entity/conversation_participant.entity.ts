import { Column, CreateDateColumn, Entity, Index, JoinColumn, ManyToOne, PrimaryGeneratedColumn } from 'typeorm';
import { ConversationEntity } from './conversation.entity';
import { ParticipantRole, ParticipantType } from 'src/common/enum/all.enum';

@Entity('conversation_participant')
@Index(['conversationId', 'participantId', 'participantType'], { unique: true })
export class ConversationParticipantEntity {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @ManyToOne(() => ConversationEntity)
  @JoinColumn({ name: 'conversation_id' })
  conversation: ConversationEntity;

  @Column({ name: 'conversation_id' })
  @Index()
  conversationId: string;

  // Polymorphic relationship
  @Column({ type: 'uuid' })
  @Index()
  participantId: string; // ID of User/Doctor/Admin

  @Column({ type: 'enum', enum: ParticipantType })
  participantType: ParticipantType;

  @Column({ type: 'enum', enum: ParticipantRole, default: ParticipantRole.MEMBER })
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

  @CreateDateColumn({ type: 'timestamptz' })
  joinedAt: Date;
}
