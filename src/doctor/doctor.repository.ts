import { EntityRepository, Repository } from 'typeorm';
import { DoctorEntity } from './entity/doctor.entity';

@EntityRepository(DoctorEntity)
export class DoctorRepository extends Repository<DoctorEntity> {}
