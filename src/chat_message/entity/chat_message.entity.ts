import { ClinicEntity } from 'src/clinic/entity/clinic.entity';
import { chat_sender_type } from 'src/common/enum/all.enum';
import { Entity, PrimaryGeneratedColumn, Column, ManyToOne, JoinColumn, CreateDateColumn, Index } from 'typeorm';

@Entity('chat_message')
export class ChatMessage {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column({ type: 'uuid' })
  @Index()
  senderId: string;

  @Column({ type: 'uuid' })
  @Index()
  receiverId: string;

  @Column({ type: 'enum', enum: chat_sender_type })
  senderType: chat_sender_type;

  @Column({ type: 'enum', enum: chat_sender_type })
  receiverType: chat_sender_type;

  @ManyToOne(() => ClinicEntity)
  @JoinColumn({ name: 'clinic_id' })
  clinic: ClinicEntity;

  @Column({ name: 'clinic_id' })
  @Index()
  clinicId: string;

  @Column({ type: 'text' })
  message: string;

  @Column({ type: 'boolean', default: false })
  isRead: boolean;

  @CreateDateColumn({ type: 'timestamptz' })
  @Index()
  sentAt: Date;
}