import {Repository } from 'typeorm';
import { ClinicMedicationStockEntity } from './entity/clinic_medication_stock.entity';

export class ClinicMedicationStockRepository {
    constructor(
        private readonly clinicMedicationStockRepository: Repository<ClinicMedicationStockEntity>,
    ) { }
}
