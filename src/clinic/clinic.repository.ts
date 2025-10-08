import { EntityRepository, Repository } from 'typeorm';
import { ClinicEntity } from './entity/clinic.entity';

@EntityRepository(ClinicEntity)
export class ClinicRepository extends Repository<ClinicEntity> {}
