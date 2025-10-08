import { EntityRepository, Repository } from 'typeorm';
import { ClinicStockEntity } from './entity/clinic_stock.entity';

@EntityRepository(ClinicStockEntity)
export class ClinicStockRepository extends Repository<ClinicStockEntity> {}
