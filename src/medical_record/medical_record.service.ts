import {
  BadRequestException,
  Injectable,
  NotFoundException,
  ForbiddenException,
} from '@nestjs/common';
import { MedicalRecordRepository } from './medical_record.repository';
import { MedicalRecordEntity } from './entity/medical_record.entity';
import { CreateMedicalRecordDto } from './dto/create-medical_record.dto';
import { UpdateMedicalRecordDto } from './dto/update-medical_record.dto';

// Allowed record types
export enum RecordType {
  CONSULTATION = 'consultation',
  LAB_RESULT = 'lab_result',
  IMAGING = 'imaging',
  PRESCRIPTION = 'prescription',
  SURGERY = 'surgery',
  DIAGNOSIS = 'diagnosis',
  VITAL_SIGNS = 'vital_signs',
  VACCINATION = 'vaccination',
  ALLERGY = 'allergy',
  OTHER = 'other',
}

@Injectable()
export class MedicalRecordService {
  constructor(private readonly recordRepository: MedicalRecordRepository) {}

  async createRecord(
    createDto: CreateMedicalRecordDto,
  ): Promise<MedicalRecordEntity> {
    // Validate record type
    const validRecordTypes = Object.values(RecordType);
    if (!validRecordTypes.includes(createDto.recordType as RecordType)) {
      throw new BadRequestException(
        `Invalid record type. Allowed types: ${validRecordTypes.join(', ')}`,
      );
    }

    // Validate userId or patientId
    if (!createDto.userId && !createDto.patientId) {
      throw new BadRequestException('Either userId or patientId is required');
    }

    // Validate createdBy
    if (!createDto.createdBy) {
      throw new BadRequestException('Creator ID is required');
    }

    // Validate data is an object
    if (typeof createDto.data !== 'object' || createDto.data === null) {
      throw new BadRequestException('Data must be a valid JSON object');
    }

    // Validate data structure based on record type
    this.validateRecordData(createDto.recordType, createDto.data);

    // Authoritatively derive userId from the database patient record.
    // If patientId is provided, ignore and overwrite any client-supplied userId.
    // If patient has no user account (clinic-only patient), userId is set to null.
    if (createDto.patientId) {
      const patient = await this.recordRepository.findPatientById(
        createDto.patientId,
      );
      createDto.userId = patient?.userId || null;
    } else if (createDto.userId) {
      // If only userId is provided, resolve patientId from patient table
      const patient = await this.recordRepository.findPatientByUserId(
        createDto.userId,
      );
      if (patient) {
        createDto.patientId = patient.id;
      }
    }

    const record = await this.recordRepository.createRecord({
      ...createDto,
      createdAt: new Date(),
      lastUpdated: new Date(),
    });

    return record;
  }

  async getRecordById(recordId: string): Promise<MedicalRecordEntity> {
    const record = await this.recordRepository.findRecordById(recordId);
    if (!record) {
      throw new NotFoundException(`Record with ID ${recordId} not found`);
    }
    return record;
  }

  async getUserRecords(
    userId: string,
    page: number = 1,
    limit: number = 10,
  ): Promise<{ data: MedicalRecordEntity[]; total: number }> {
    if (!userId) {
      throw new BadRequestException('User ID is required');
    }
    return this.recordRepository.findRecordsByUserId(userId, page, limit);
  }

  async getPatientRecords(
    patientId: string,
    userId?: string,
    page: number = 1,
    limit: number = 10,
    branchId?: string,
  ): Promise<{ data: MedicalRecordEntity[]; total: number }> {
    if (!patientId && !userId) {
      throw new BadRequestException('Patient ID or User ID is required');
    }
    return this.recordRepository.findRecordsByPatientOrUser(
      patientId,
      userId,
      page,
      limit,
      branchId,
    );
  }

  async getRecordsByType(
    userId: string,
    recordType: string,
    page: number = 1,
    limit: number = 10,
  ): Promise<{ data: MedicalRecordEntity[]; total: number }> {
    if (!userId) {
      throw new BadRequestException('User ID is required');
    }

    const validRecordTypes = Object.values(RecordType);
    if (!validRecordTypes.includes(recordType as RecordType)) {
      throw new BadRequestException(
        `Invalid record type. Allowed types: ${validRecordTypes.join(', ')}`,
      );
    }

    return this.recordRepository.findRecordsByUserIdAndType(
      userId,
      recordType,
      page,
      limit,
    );
  }

  async getRecordsByDateRange(
    userId: string,
    startDate: Date,
    endDate: Date,
    page: number = 1,
    limit: number = 10,
  ): Promise<{ data: MedicalRecordEntity[]; total: number }> {
    if (!userId) {
      throw new BadRequestException('User ID is required');
    }

    if (!startDate || !endDate) {
      throw new BadRequestException('Start and end dates are required');
    }

    if (new Date(startDate) > new Date(endDate)) {
      throw new BadRequestException('Start date must be before end date');
    }

    return this.recordRepository.findRecordsByDateRange(
      userId,
      new Date(startDate),
      new Date(endDate),
      page,
      limit,
    );
  }

  async updateRecord(
    recordId: string,
    updateDto: UpdateMedicalRecordDto,
    createdBy: string,
  ): Promise<MedicalRecordEntity> {
    const record = await this.getRecordById(recordId);

    // Authorization: only creator can update
    if (record.createdBy !== createdBy) {
      throw new ForbiddenException(
        'You do not have permission to update this record',
      );
    }

    // Validate record type if changing
    if (updateDto.recordType) {
      const validRecordTypes = Object.values(RecordType);
      if (!validRecordTypes.includes(updateDto.recordType as RecordType)) {
        throw new BadRequestException(
          `Invalid record type. Allowed types: ${validRecordTypes.join(', ')}`,
        );
      }
    }

    // Validate data if present
    if (updateDto.data) {
      if (typeof updateDto.data !== 'object' || updateDto.data === null) {
        throw new BadRequestException('Data must be a valid JSON object');
      }
      const recordType = updateDto.recordType || record.recordType;
      this.validateRecordData(recordType, updateDto.data);
    }

    const updateData: any = {};
    if (updateDto.data) updateData.data = updateDto.data;
    if (updateDto.recordType) updateData.recordType = updateDto.recordType;

    return this.recordRepository.updateRecord(recordId, updateData);
  }

  async deleteRecord(recordId: string, createdBy: string): Promise<void> {
    const record = await this.getRecordById(recordId);

    // Authorization: only creator can delete
    if (record.createdBy !== createdBy) {
      throw new ForbiddenException(
        'You do not have permission to delete this record',
      );
    }

    await this.recordRepository.deleteRecord(recordId);
  }

  async getRecordTimeline(
    userId: string,
    page: number = 1,
    limit: number = 20,
  ): Promise<{ data: MedicalRecordEntity[]; total: number }> {
    if (!userId) {
      throw new BadRequestException('User ID is required');
    }
    return this.recordRepository.findTimelineRecords(userId, page, limit);
  }

  async searchRecords(
    userId: string,
    searchTerm: string,
    recordType?: string,
    page: number = 1,
    limit: number = 10,
  ): Promise<{ data: MedicalRecordEntity[]; total: number }> {
    if (!userId) {
      throw new BadRequestException('User ID is required');
    }

    if ((!searchTerm || searchTerm.trim().length === 0) && !recordType) {
      throw new BadRequestException('Search term or record type is required');
    }

    return this.recordRepository.searchRecords(
      userId,
      searchTerm,
      recordType,
      page,
      limit,
    );
  }

  async getRecordsByCreator(
    createdBy: string,
    page: number = 1,
    limit: number = 10,
  ): Promise<{ data: MedicalRecordEntity[]; total: number }> {
    if (!createdBy) {
      throw new BadRequestException('Creator ID is required');
    }
    return this.recordRepository.findRecordsByCreator(createdBy, page, limit);
  }

  async canUserAccessRecord(
    recordId: string,
    userId: string,
  ): Promise<boolean> {
    const record = await this.getRecordById(recordId);

    // Record owner always has access
    if (record.userId === userId) {
      return true;
    }

    // Creator has access
    if (record.createdBy === userId) {
      return true;
    }

    return false;
  }

  private validateRecordData(recordType: string, data: any): void {
    const requiredFields: { [key: string]: string[] } = {
      [RecordType.CONSULTATION]: ['chiefComplaint', 'diagnosis'],
      [RecordType.LAB_RESULT]: ['testName'],
      [RecordType.VITAL_SIGNS]: ['systolic', 'diastolic'],
      [RecordType.PRESCRIPTION]: ['medication'],
      [RecordType.DIAGNOSIS]: ['primaryDiagnosis'],
      [RecordType.ALLERGY]: ['allergen'],
      [RecordType.SURGERY]: ['procedure'],
      [RecordType.IMAGING]: ['modality'],
      [RecordType.VACCINATION]: ['vaccineName'],
    };

    if (requiredFields[recordType]) {
      const missing = requiredFields[recordType].filter(
        (field) => !data[field],
      );
      if (missing.length > 0) {
        throw new BadRequestException(
          `Missing required fields for ${recordType}: ${missing.join(', ')}`,
        );
      }
    }
  }

  async getRecordTypes(userId: string): Promise<string[]> {
    if (!userId) {
      throw new BadRequestException('User ID is required');
    }
    return this.recordRepository.findRecordTypes(userId);
  }

  async getRecordCountByType(
    userId: string,
    recordType: string,
  ): Promise<number> {
    if (!userId) {
      throw new BadRequestException('User ID is required');
    }
    return this.recordRepository.countRecordsByType(userId, recordType);
  }
}
