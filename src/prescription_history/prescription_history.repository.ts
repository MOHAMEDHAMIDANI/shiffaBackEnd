import { Repository } from 'typeorm';
import { PrescriptionHistoryEntity } from './entity/prescription_history.entity';


export class PrescriptionHistoryRepository {
    constructor(
        private readonly prescriptionHistoryRepository: Repository<PrescriptionHistoryEntity>,
    ) {}
}
