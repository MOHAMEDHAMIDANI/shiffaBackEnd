import { EntityRepository, Repository } from 'typeorm';
import { ChatMessageEntity } from './entity/chat_message.entity';

@EntityRepository(ChatMessageEntity)
export class ChatMessageRepository extends Repository<ChatMessageEntity> {}
