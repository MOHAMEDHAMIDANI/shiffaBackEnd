import { EntityRepository, Repository } from 'typeorm';
import { ClinicMedicationStockEntity } from './entity/clinic_medication_stock.entity';

@EntityRepository(ClinicMedicationStockEntity)
export class ClinicMedicationStockRepository extends Repository<ClinicMedicationStockEntity> {}
