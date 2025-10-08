import { EntityRepository, Repository } from 'typeorm';
import { ClinicChatMemberEntity } from './entity/clinic_chat_member.entity';

@EntityRepository(ClinicChatMemberEntity)
export class ClinicChatMemberRepository extends Repository<ClinicChatMemberEntity> {}
