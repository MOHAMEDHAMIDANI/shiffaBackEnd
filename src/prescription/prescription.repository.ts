import { EntityRepository, Repository } from 'typeorm';
import { PrescriptionEntity } from './entity/prescription.entity';

@EntityRepository(PrescriptionEntity)
export class PrescriptionRepository extends Repository<PrescriptionEntity> {}
