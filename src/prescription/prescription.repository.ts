import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { PrescriptionEntity } from './entity/prescription.entity';

@Injectable()
export class PrescriptionRepository {
    constructor(
        @InjectRepository(PrescriptionEntity)
        private readonly prescriptionRepository: Repository<PrescriptionEntity>,
    ) {}
}
