import { PartialType } from '@nestjs/swagger';
import { CreateConversationParticipantDto } from './create-conversation_participant.dto';

export class UpdateConversationParticipantDto extends PartialType(
  CreateConversationParticipantDto,
) {}
