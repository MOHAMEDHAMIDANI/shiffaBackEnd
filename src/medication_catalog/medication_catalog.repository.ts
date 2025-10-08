import { EntityRepository, Repository } from 'typeorm';
import { MedicationCatalogEntity } from './entity/medication_catalog.entity';

@EntityRepository(MedicationCatalogEntity)
export class MedicationCatalogRepository extends Repository<MedicationCatalogEntity> {}
