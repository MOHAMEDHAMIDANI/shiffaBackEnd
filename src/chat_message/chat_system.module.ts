import { Module } from '@nestjs/common';
import { ChatSystemController } from './chat_system.controller';
import { ChatSystemService } from './chat_system.service';

@Module({
  controllers: [ChatSystemController],
  providers: [ChatSystemService]
})
export class ChatSystemModule {}
