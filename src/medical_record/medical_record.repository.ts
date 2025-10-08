import { EntityRepository, Repository } from 'typeorm';
import { MedicalRecordEntity } from './entity/medical_record.entity';

@EntityRepository(MedicalRecordEntity)
export class MedicalRecordRepository extends Repository<MedicalRecordEntity> {}
