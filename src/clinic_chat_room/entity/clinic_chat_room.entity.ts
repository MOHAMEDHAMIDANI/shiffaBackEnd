import { Entity, PrimaryGeneratedColumn, Column } from 'typeorm';

@Entity('clinic_chat_room')
export class ClinicChatRoomEntity {
  @PrimaryGeneratedColumn()
  id: number;
  // Add your columns here
}
