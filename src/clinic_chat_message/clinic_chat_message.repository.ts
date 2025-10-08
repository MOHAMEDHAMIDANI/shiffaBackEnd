import { EntityRepository, Repository } from 'typeorm';
import { ClinicChatMessageEntity } from './entity/clinic_chat_message.entity';

@EntityRepository(ClinicChatMessageEntity)
export class ClinicChatMessageRepository extends Repository<ClinicChatMessageEntity> {}
