import { Module } from '@nestjs/common';
import { ClinicChatMessageController } from './clinic_chat_message.controller';
import { ClinicChatMessageService } from './clinic_chat_message.service';

@Module({
  controllers: [ClinicChatMessageController],
  providers: [ClinicChatMessageService]
})
export class ClinicChatMessageModule {}
