import { Entity, PrimaryGeneratedColumn, Column } from 'typeorm';

@Entity('clinic_chat_message')
export class ClinicChatMessageEntity {
  @PrimaryGeneratedColumn()
  id: number;
  // Add your columns here
}
