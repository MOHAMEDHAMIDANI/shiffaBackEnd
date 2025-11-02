import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { ClinicEntity } from './entity/clinic.entity';

@Injectable()
export class ClinicRepository {
    constructor(
        @InjectRepository(ClinicEntity)
        private readonly clinicRepository: Repository<ClinicEntity>
    ) { }
}
