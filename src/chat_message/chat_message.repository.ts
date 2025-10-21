import { ClinicChatMessageEntity } from 'src/clinic_chat_message/entity/clinic_chat_message.entity';
import { EntityRepository, Repository } from 'typeorm';

@EntityRepository(ClinicChatMessageEntity)
export class ChatMessageRepository extends Repository<ClinicChatMessageEntity> {}
