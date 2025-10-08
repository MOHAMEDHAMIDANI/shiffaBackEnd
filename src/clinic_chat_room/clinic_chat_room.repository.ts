import { EntityRepository, Repository } from 'typeorm';
import { ClinicChatRoomEntity } from './entity/clinic_chat_room.entity';

@EntityRepository(ClinicChatRoomEntity)
export class ClinicChatRoomRepository extends Repository<ClinicChatRoomEntity> {}
