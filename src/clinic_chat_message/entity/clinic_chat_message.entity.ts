import { ClinicChatRoomEntity } from 'src/clinic_chat_room/entity/clinic_chat_room.entity';
import { DoctorEntity } from 'src/doctor/entity/doctor.entity';
import { Entity, PrimaryGeneratedColumn, Column, ManyToOne, JoinColumn, CreateDateColumn, Index } from 'typeorm';


@Entity('clinic_chat_message')
export class ClinicChatMessageEntity {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @ManyToOne(() => ClinicChatRoomEntity)
  @JoinColumn({ name: 'room_id' })
  room: ClinicChatRoomEntity;

  @Column({ name: 'room_id' })
  @Index()
  roomId: string;

  @ManyToOne(() => DoctorEntity)
  @JoinColumn({ name: 'sender_id' })
  sender: DoctorEntity;

  @Column({ name: 'sender_id' })
  @Index()
  senderId: string;

  @Column({ type: 'text' })
  message: string;

  @Column({ type: 'varchar', length: 20, default: 'TEXT' })
  messageType: string;

  @Column({ type: 'text', nullable: true })
  fileUrl: string;

  @Column({ type: 'boolean', default: false })
  isEdited: boolean;

  @Column({ type: 'boolean', default: false })
  isPinned: boolean;

  @ManyToOne(() => ClinicChatMessageEntity, { nullable: true })
  @JoinColumn({ name: 'replied_to_id' })
  repliedTo: ClinicChatMessageEntity;

  @Column({ name: 'replied_to_id', nullable: true })
  repliedToId: string;

  @CreateDateColumn({ type: 'timestamptz' })
  @Index()
  sentAt: Date;

  @Column({ type: 'timestamptz', nullable: true })
  editedAt: Date;
}