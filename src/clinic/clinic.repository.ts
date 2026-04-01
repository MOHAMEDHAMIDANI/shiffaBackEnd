import { Injectable, NotFoundException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { ClinicEntity } from './entity/clinic.entity';
import { CreateClinicDto } from './dto/create-clinic.dto';
import { UpdateClinicDto } from './dto/update-clinic.dto';
import { v4 as uuidv4 } from 'uuid';
@Injectable()
export class ClinicRepository {
    constructor(
        @InjectRepository(ClinicEntity)
        private readonly clinicRepository: Repository<ClinicEntity>
    ) { }
    async createClinic(createClinicDto: CreateClinicDto, clinicOwner): Promise<ClinicEntity> {
        const entity = this.clinicRepository.create({ id: uuidv4(), owner: clinicOwner, ownerId: clinicOwner.id, ...createClinicDto });
        return this.clinicRepository.save(entity);
    }

    async findAll(): Promise<ClinicEntity[]> {
        return this.clinicRepository.find({ order: { createdAt: 'DESC' } });
    }

    async findAllWithBranches(): Promise<ClinicEntity[]> {
        return this.clinicRepository.find({
            order: { createdAt: 'DESC' },
            relations: ['branches', 'subscription', 'subscription.plan'],
        });
    }

    async findByIdWithBranches(id: string): Promise<ClinicEntity | null> {
        return this.clinicRepository.findOne({
            where: { id },
            relations: ['branches', 'subscription', 'subscription.plan'],
        });
    }

    async findOneById(id: string, userId: string): Promise<ClinicEntity> {
        const found = await this.clinicRepository.findOne({ 
            where: { id: id, ownerId: userId }, 
            relations: ['branches', 'subscription', 'subscription.plan'] 
        });
        if (!found) throw new NotFoundException('Clinic not found ');
        return found;
    }

    async update(id: string, clinicOwnerId: string, dto: UpdateClinicDto): Promise<ClinicEntity> {
        const existing = await this.findOneById(id, clinicOwnerId);
        if (!existing) throw new NotFoundException('Clinic not found');
        Object.assign(existing, dto);
        return this.clinicRepository.save(existing);
    }

    async delete(id: string): Promise<void> {
        const res = await this.clinicRepository.delete(id);
        if (!res.affected) throw new NotFoundException('Clinic not found');
    }
    async save(clinic: ClinicEntity): Promise<ClinicEntity> {
        return this.clinicRepository.save(clinic);
    }
    async checkIfClinicOwnerHasSpecificClinic(clinicId: string, clinicOwnerId: string): Promise<boolean> {
        const clinic = await this.findOneById(clinicId, clinicOwnerId);
        if (!clinic) {
            return false;
        }
        return true;
    }
}
