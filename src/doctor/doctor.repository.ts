import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { DoctorEntity } from './entity/doctor.entity';

@Injectable()
export class DoctorRepository {
    constructor(
        @InjectRepository(DoctorEntity)
        private readonly doctorRepository: Repository<DoctorEntity>,
    ) { }
}
