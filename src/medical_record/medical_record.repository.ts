import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { MedicalRecordEntity } from './entity/medical_record.entity';

@Injectable()
export class MedicalRecordRepository{
    constructor(
        @InjectRepository(MedicalRecordEntity)
        private readonly medicalRecordRepository: Repository<MedicalRecordEntity>,
    ) { }
}
