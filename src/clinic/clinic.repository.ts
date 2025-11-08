import { Injectable, NotFoundException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { ClinicEntity } from './entity/clinic.entity';
import { CreateClinicDto } from './dto/create-clinic.dto';
import { UpdateClinicDto } from './dto/update-clinic.dto';

@Injectable()
export class ClinicRepository {
    constructor(
        @InjectRepository(ClinicEntity)
        private readonly clinicRepository: Repository<ClinicEntity>
    ) { }
    async create(createClinicDto: CreateClinicDto): Promise<ClinicEntity> {
        const entity = this.clinicRepository.create(createClinicDto);
        return this.clinicRepository.save(entity);
    }

    async findAll(): Promise<ClinicEntity[]> {
        return this.clinicRepository.find({ order: { createdAt: 'DESC' } });
    }

    async findOne(id: string): Promise<ClinicEntity> {
        const found = await this.clinicRepository.findOne({ where: { id } });
        if (!found) throw new NotFoundException('Clinic not found');
        return found;
    }

    async update(id: string, dto: UpdateClinicDto): Promise<ClinicEntity> {
        const existing = await this.findOne(id);
        Object.assign(existing, dto);
        return this.clinicRepository.save(existing);
    }

    async remove(id: string): Promise<void> {
        const res = await this.clinicRepository.delete(id);
        if (!res.affected) throw new NotFoundException('Clinic not found');
    }
    async save(clinic: ClinicEntity): Promise<ClinicEntity> {
        return this.clinicRepository.save(clinic);
    }
}
