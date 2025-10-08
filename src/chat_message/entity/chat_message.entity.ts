import { Entity, PrimaryGeneratedColumn, Column } from 'typeorm';

@Entity('chat_message')
export class ChatMessageEntity {
  @PrimaryGeneratedColumn()
  id: number;
  // Add your columns here
}
