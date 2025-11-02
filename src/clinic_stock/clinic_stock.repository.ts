import {Repository } from 'typeorm';
import { ClinicStockEntity } from './entity/clinic_stock.entity';

export class ClinicStockRepository {
    constructor(
        private readonly clinicStockRepository: Repository<ClinicStockEntity>,
    ) { }
}
