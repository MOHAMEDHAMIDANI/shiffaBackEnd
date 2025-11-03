import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { MedicalDocumentEntity } from './entity/medical_document.entity';

@Injectable()
export class MedicalDocumentRepository {
    constructor(
        @InjectRepository(MedicalDocumentEntity)
        private readonly medicalDocumentRepository: Repository<MedicalDocumentEntity>,
    ) { }
}
