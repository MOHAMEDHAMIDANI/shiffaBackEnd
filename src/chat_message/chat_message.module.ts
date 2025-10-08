import { Module } from '@nestjs/common';
import { ChatMessageController } from './chat_message.controller';
import { ChatMessageService } from './chat_message.service';

@Module({
  controllers: [ChatMessageController],
  providers: [ChatMessageService]
})
export class ChatMessageModule {}
