import { EntityRepository, Repository } from 'typeorm';
import { DoctorAvailabilityEntity } from './entity/doctor_availability.entity';

@EntityRepository(DoctorAvailabilityEntity)
export class DoctorAvailabilityRepository extends Repository<DoctorAvailabilityEntity> {}
