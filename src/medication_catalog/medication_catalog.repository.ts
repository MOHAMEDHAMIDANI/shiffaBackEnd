import { Repository } from 'typeorm';
import { MedicationCatalogEntity } from './entity/medication_catalog.entity';


export class MedicationCatalogRepository {
    constructor(
        private readonly medicationCatalogRepository: Repository<MedicationCatalogEntity>,
    ) {}
}
