import { EntityRepository, Repository } from 'typeorm';
import { PrescriptionHistoryEntity } from './entity/prescription_history.entity';

@EntityRepository(PrescriptionHistoryEntity)
export class PrescriptionHistoryRepository extends Repository<PrescriptionHistoryEntity> {}
