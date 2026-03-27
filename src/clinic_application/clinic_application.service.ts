import { Injectable, InternalServerErrorException, NotFoundException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { ClinicApplication } from './entity/clinic_application.entity';
import { CreateClinicApplicationDto } from './dto/create-clinic-application.dto';
import { UpdateClinicApplicationDto } from './dto/update-clinic-application.dto';

@Injectable()
export class ClinicApplicationService {
    constructor(
        @InjectRepository(ClinicApplication)
        private readonly applicationRepository: Repository<ClinicApplication>,
    ) { }

    async createApplication(
        dto: CreateClinicApplicationDto,
    ): Promise<ClinicApplication> {
        try {
            const application = this.applicationRepository.create(dto);
            return await this.applicationRepository.save(application);
        } catch (error) {
            console.error('Error creating clinic application:', error);
            throw new InternalServerErrorException('Failed to submit application');
        }
    }

    async updateApplicationStatus(id: number, dto: UpdateClinicApplicationDto): Promise<ClinicApplication> {
        const application = await this.applicationRepository.findOne({ where: { id: id as any } });
        if (!application) {
            throw new NotFoundException(`Clinic application with ID ${id} not found`);
        }

        Object.assign(application, dto);
        return await this.applicationRepository.save(application);
    }
}
