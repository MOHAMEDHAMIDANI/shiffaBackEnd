import { Entity, PrimaryGeneratedColumn, Column } from 'typeorm';

@Entity('clinic_chat_member')
export class ClinicChatMemberEntity {
  @PrimaryGeneratedColumn()
  id: number;
  // Add your columns here
}
