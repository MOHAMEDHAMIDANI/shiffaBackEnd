import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { JwtModule } from '@nestjs/jwt';
import { ConfigModule } from '@nestjs/config';
import { ConversationEntity } from './entity/conversation.entity';
import { ConversationParticipantEntity } from './entity/conversation_participant.entity';
import { MessageEntity } from './entity/message.entity';
import { MessageReadReceiptEntity } from './entity/message_read_receipt.entity';
import { FileAttachmentEntity } from './entity/file_attachment.entity';
import { TypingIndicatorEntity } from './entity/typing_indicator.entity';
import { ConversationController } from './conversation.controller';
import { MessageController } from './message.controller';
import { TypingIndicatorController } from './typing_indicator.controller';
import { ConversationService } from './conversation.service';
import { MessageService } from './message.service';
import { TypingIndicatorService } from './typing_indicator.service';
import { ChatGateway } from './chat.gateway';
import { ChatEventsListener } from './chat-events.listener';
import { ClinicBranchEntity } from 'src/clinic_branch/entity/clinic_branch.entity';
import { UserEntity } from 'src/user/entity/user.entity';

@Module({
  imports: [
    ConfigModule,
    JwtModule.register({}),
    TypeOrmModule.forFeature([
      ConversationEntity,
      ConversationParticipantEntity,
      MessageEntity,
      MessageReadReceiptEntity,
      FileAttachmentEntity,
      TypingIndicatorEntity,
      ClinicBranchEntity,
      UserEntity,
    ]),
  ],
  controllers: [
    ConversationController,
    MessageController,
    TypingIndicatorController,
  ],
  providers: [
    ConversationService,
    MessageService,
    TypingIndicatorService,
    ChatGateway,
    ChatEventsListener,
  ],
  exports: [ConversationService, MessageService, TypingIndicatorService],
})
export class ChatSystemModule {}
