import { Repository } from 'typeorm';
import { PrescriptionItemEntity } from './entity/prescription_item.entity';


export class PrescriptionItemRepository {
    constructor(private readonly repository: Repository<PrescriptionItemEntity>) { }
}
