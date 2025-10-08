import { Module } from '@nestjs/common';
import { ClinicChatRoomController } from './clinic_chat_room.controller';
import { ClinicChatRoomService } from './clinic_chat_room.service';

@Module({
  controllers: [ClinicChatRoomController],
  providers: [ClinicChatRoomService]
})
export class ClinicChatRoomModule {}
