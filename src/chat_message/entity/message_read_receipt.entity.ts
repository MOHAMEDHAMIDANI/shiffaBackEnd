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
import { ParticipantType } from 'src/common/enum/all.enum';

@Entity('message_read_receipt')
@Index(['messageId', 'participantId'], { unique: true })
@Index(['participantId', 'participantType'])
export class MessageReadReceiptEntity {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @ManyToOne(() => MessageEntity)
  @JoinColumn({ name: 'message_id' })
  message: MessageEntity;

  @Column({ name: 'message_id' })
  messageId: string;

  @Column({ type: 'uuid' })
  participantId: string;

  @Column({ type: 'enum', enum: ParticipantType })
  participantType: ParticipantType;

  @CreateDateColumn({ type: 'timestamptz' })
  readAt: Date;
}
