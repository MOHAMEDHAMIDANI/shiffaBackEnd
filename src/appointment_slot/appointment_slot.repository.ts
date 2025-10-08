import { EntityRepository, Repository } from 'typeorm';
import { AppointmentSlotEntity } from './entity/appointment_slot.entity';

@EntityRepository(AppointmentSlotEntity)
export class AppointmentSlotRepository extends Repository<AppointmentSlotEntity> {}
