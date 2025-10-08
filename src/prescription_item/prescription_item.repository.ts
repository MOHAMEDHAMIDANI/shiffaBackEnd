import { EntityRepository, Repository } from 'typeorm';
import { PrescriptionItemEntity } from './entity/prescription_item.entity';

@EntityRepository(PrescriptionItemEntity)
export class PrescriptionItemRepository extends Repository<PrescriptionItemEntity> {}
