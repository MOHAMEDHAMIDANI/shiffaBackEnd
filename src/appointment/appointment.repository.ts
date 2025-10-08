import { EntityRepository, Repository } from 'typeorm';
import { AppointmentEntity } from './entity/appointment.entity';

@EntityRepository(AppointmentEntity)
export class AppointmentRepository extends Repository<AppointmentEntity> {}
