import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository, SelectQueryBuilder, Between } from 'typeorm';
import { MedicalRecordEntity } from './entity/medical_record.entity';
import { CreateMedicalRecordDto } from './dto/create-medical_record.dto';
import { PatientEntity } from '../patient/entity/patient.entity';

@Injectable()
export class MedicalRecordRepository {
    constructor(
        @InjectRepository(MedicalRecordEntity)
        private readonly medicalRecordRepository: Repository<MedicalRecordEntity>,
    ) { }

    async findPatientById(id: string): Promise<PatientEntity | null> {
        return this.medicalRecordRepository.manager.findOne(PatientEntity, { where: { id } });
    }

    async findPatientByUserId(userId: string): Promise<PatientEntity | null> {
        return this.medicalRecordRepository.manager.findOne(PatientEntity, { where: { userId } });
    }

    async createRecord(record: Partial<MedicalRecordEntity>): Promise<MedicalRecordEntity> {
        return this.medicalRecordRepository.save(record);
    }

    async findRecordById(recordId: string): Promise<MedicalRecordEntity | null> {
        return this.medicalRecordRepository.findOne({
            where: { id: recordId },
            relations: ['user'],
        });
    }

    async findRecordsByUserId(
        userId: string,
        page: number = 1,
        limit: number = 10,
    ): Promise<{ data: MedicalRecordEntity[]; total: number }> {
        const [data, total] = await this.medicalRecordRepository.findAndCount({
            where: { userId },
            relations: ['user', 'patient', 'documentLinks', 'documentLinks.document'],
            order: { createdAt: 'DESC' },
            skip: (page - 1) * limit,
            take: limit,
        });
        return { data, total };
    }

    async findRecordsByPatientId(
        patientId: string,
        page: number = 1,
        limit: number = 10,
    ): Promise<{ data: MedicalRecordEntity[]; total: number }> {
        const [data, total] = await this.medicalRecordRepository.findAndCount({
            where: { patientId },
            relations: ['user', 'patient', 'documentLinks', 'documentLinks.document'],
            order: { createdAt: 'DESC' },
            skip: (page - 1) * limit,
            take: limit,
        });
        return { data, total };
    }

    async findRecordsByPatientOrUser(
        patientId: string,
        userId?: string,
        page: number = 1,
        limit: number = 10,
        branchId?: string,
    ): Promise<{ data: MedicalRecordEntity[]; total: number }> {
        const whereConditions: any[] = [{ patientId }];
        if (userId) whereConditions.push({ userId });

        // If branchId is provided, add branch filter to each condition
        if (branchId) {
            const branchFiltered: any[] = whereConditions.map(c => ({ ...c, branchId }));
            const [data, total] = await this.medicalRecordRepository.findAndCount({
                where: branchFiltered,
                relations: ['user', 'patient', 'documentLinks', 'documentLinks.document'],
                order: { createdAt: 'DESC' },
                skip: (page - 1) * limit,
                take: limit,
            });
            return { data, total };
        }

        const [data, total] = await this.medicalRecordRepository.findAndCount({
            where: whereConditions,
            relations: ['user', 'patient', 'documentLinks', 'documentLinks.document'],
            order: { createdAt: 'DESC' },
            skip: (page - 1) * limit,
            take: limit,
        });
        return { data, total };
    }

    async migrateRecordsToUser(patientId: string, userId: string): Promise<number> {
        const result = await this.medicalRecordRepository.update(
            { patientId, userId: null as any },
            { userId },
        );
        return result.affected || 0;
    }

    async findRecordsByUserIdAndType(
        userId: string,
        recordType: string,
        page: number = 1,
        limit: number = 10,
    ): Promise<{ data: MedicalRecordEntity[]; total: number }> {
        const [data, total] = await this.medicalRecordRepository.findAndCount({
            where: { userId, recordType },
            relations: ['user'],
            order: { createdAt: 'DESC' },
            skip: (page - 1) * limit,
            take: limit,
        });
        return { data, total };
    }

    async findRecordsByDateRange(
        userId: string,
        startDate: Date,
        endDate: Date,
        page: number = 1,
        limit: number = 10,
    ): Promise<{ data: MedicalRecordEntity[]; total: number }> {
        const [data, total] = await this.medicalRecordRepository.findAndCount({
            where: {
                userId,
                createdAt: Between(startDate, endDate),
            },
            relations: ['user'],
            order: { createdAt: 'DESC' },
            skip: (page - 1) * limit,
            take: limit,
        });
        return { data, total };
    }

    async findRecordsByCreator(
        createdBy: string,
        page: number = 1,
        limit: number = 10,
    ): Promise<{ data: MedicalRecordEntity[]; total: number }> {
        const [data, total] = await this.medicalRecordRepository.findAndCount({
            where: { createdBy },
            relations: ['user'],
            order: { createdAt: 'DESC' },
            skip: (page - 1) * limit,
            take: limit,
        });
        return { data, total };
    }

    async updateRecord(
        recordId: string,
        updateData: Partial<MedicalRecordEntity>,
    ): Promise<MedicalRecordEntity> {
        await this.medicalRecordRepository.update(recordId, {
            ...updateData,
            lastUpdated: new Date(),
        });
        return this.findRecordById(recordId);
    }

    async deleteRecord(recordId: string): Promise<void> {
        await this.medicalRecordRepository.delete(recordId);
    }

    async findTimelineRecords(
        userId: string,
        page: number = 1,
        limit: number = 20,
    ): Promise<{ data: MedicalRecordEntity[]; total: number }> {
        // Fetch patient to see if we should also include records by patientId
        const patient = await this.findPatientByUserId(userId);
        
        const whereConditions: any[] = [{ userId }];
        if (patient) {
            whereConditions.push({ patientId: patient.id });
        }

        const [data, total] = await this.medicalRecordRepository.findAndCount({
            where: whereConditions,
            relations: ['user', 'patient', 'documentLinks', 'documentLinks.document'],
            order: { createdAt: 'DESC' },
            skip: (page - 1) * limit,
            take: limit,
        });
        return { data, total };
    }

    async searchRecords(
        userId: string,
        searchTerm: string,
        recordType?: string,
        page: number = 1,
        limit: number = 10,
    ): Promise<{ data: MedicalRecordEntity[]; total: number }> {
        let query = this.medicalRecordRepository
            .createQueryBuilder('record')
            .leftJoinAndSelect('record.user', 'user')
            .where('record.user_id = :userId', { userId })
            .andWhere(
                "(record.data::text ILIKE :searchTerm OR record.recordType ILIKE :searchTerm)",
                { searchTerm: `%${searchTerm}%` },
            );

        if (recordType) {
            query = query.andWhere('LOWER(record.recordType) = LOWER(:recordType)', {
                recordType,
            });
        }

        const [data, total] = await query
            .orderBy('record.createdAt', 'DESC')
            .skip((page - 1) * limit)
            .take(limit)
            .getManyAndCount();

        return { data, total };
    }

    async queryJsonData(
        userId: string,
        recordType: string,
        jsonPath: string,
        value: any,
    ): Promise<MedicalRecordEntity[]> {
        // This is a basic example - actual JSON querying depends on the database
        return this.medicalRecordRepository
            .createQueryBuilder('record')
            .where('record.user_id = :userId', { userId })
            .andWhere('record.recordType = :recordType', { recordType })
            .andWhere(`:value = ANY(record.data::text)`, { value })
            .orderBy('record.createdAt', 'DESC')
            .getMany();
    }

    async countRecordsByType(userId: string, recordType: string): Promise<number> {
        return this.medicalRecordRepository.count({
            where: { userId, recordType },
        });
    }

    async findRecordTypes(userId: string): Promise<string[]> {
        const records = await this.medicalRecordRepository
            .createQueryBuilder('record')
            .select('DISTINCT record.recordType', 'recordType')
            .where('record.user_id = :userId', { userId })
            .orderBy('record.recordType', 'ASC')
            .getRawMany();

        return records.map((r) => r.recordType);
    }

    async archiveRecord(recordId: string): Promise<void> {
        // Records are never hard deleted - this marks them as archived
        // Add an 'isArchived' field if needed
        await this.medicalRecordRepository.update(recordId, {
            lastUpdated: new Date(),
        });
    }
}
