import { Repository } from 'typeorm';
import { PatientEntity } from './entity/patient.entity';
import { InjectRepository } from '@nestjs/typeorm';
import { Injectable } from '@nestjs/common';
import { CreatePatientDto } from './dto/create-patient.dto';
import { UpdatePatientDto } from './dto/update-patient.dto';
import { CreateClinicPatientDto } from './dto/create-clinic-patient.dto';

@Injectable()
export class patientRepository {
  constructor(
    @InjectRepository(PatientEntity)
    private readonly patientRepository: Repository<PatientEntity>,
  ) {}

  /**
   * Create a new patient record (linked to user)
   */
  async createPatient(createPatientDto: CreatePatientDto): Promise<PatientEntity> {
    const patient = this.patientRepository.create(createPatientDto);
    return this.patientRepository.save(patient);
  }

  /**
   * Create a clinic-specific patient record (not linked to user initially)
   */
  async createClinicPatient(
    createClinicPatientDto: CreateClinicPatientDto,
  ): Promise<PatientEntity> {
    const patient = this.patientRepository.create(createClinicPatientDto);
    return this.patientRepository.save(patient);
  }

  /**
   * Find patient by ID
   */
  async findPatientById(patientId: string): Promise<PatientEntity | null> {
    return this.patientRepository.findOne({
      where: { id: patientId },
      relations: ['user', 'clinic'],
    });
  }

  /**
   * Find patient by user ID
   */
  async findPatientByUserId(userId: string): Promise<PatientEntity | null> {
    return this.patientRepository.findOne({
      where: { userId, isArchived: false },
      relations: ['user', 'clinic'],
    });
  }

  /**
   * Find all clinic patients (excluding archived)
   */
  async findPatientsByClinicId(clinicId: string): Promise<PatientEntity[]> {
    return this.patientRepository.find({
      where: { clinicId, isArchived: false },
      relations: ['user', 'clinic'],
      order: { createdAt: 'DESC' },
    });
  }

  /**
   * Find all patients for a clinic with pagination
   */
  async findPatientsByClinicIdPaginated(
    clinicId: string,
    page: number = 1,
    limit: number = 10,
  ): Promise<{ data: PatientEntity[]; total: number }> {
    const [data, total] = await this.patientRepository.findAndCount({
      where: { clinicId, isArchived: false },
      relations: ['user', 'clinic'],
      order: { createdAt: 'DESC' },
      skip: (page - 1) * limit,
      take: limit,
    });

    return { data, total };
  }

  /**
   * Update patient information
   */
  async updatePatient(
    patientId: string,
    updatePatientDto: UpdatePatientDto,
  ): Promise<PatientEntity> {
    await this.patientRepository.update(patientId, updatePatientDto);
    return this.findPatientById(patientId);
  }

  /**
   * Soft delete (archive) a patient record
   */
  async archivePatient(patientId: string): Promise<void> {
    await this.patientRepository.update(patientId, {
      isArchived: true,
      archivedAt: new Date(),
    });
  }

  /**
   * Restore an archived patient record
   */
  async restorePatient(patientId: string): Promise<void> {
    await this.patientRepository.update(patientId, {
      isArchived: false,
      archivedAt: null,
    });
  }

  /**
   * Link a clinic patient record to an existing user
   * This merges clinic patient data with user patient entity
   */
  async linkPatientToUser(
    patientId: string,
    userId: string,
  ): Promise<PatientEntity> {
    const patient = await this.findPatientById(patientId);
    if (!patient) {
      throw new Error(`Patient with ID ${patientId} not found`);
    }

    // Link the patient to the user
    patient.userId = userId;
    return this.patientRepository.save(patient);
  }

  /**
   * Unlink a patient from a user (keeps clinic record but removes user link)
   */
  async unlinkPatientFromUser(patientId: string): Promise<PatientEntity> {
    const patient = await this.findPatientById(patientId);
    if (!patient) {
      throw new Error(`Patient with ID ${patientId} not found`);
    }

    patient.userId = null;
    patient.user = null;
    return this.patientRepository.save(patient);
  }

  /**
   * Check if a clinic has a patient record
   */
  async doesClinicHavePatient(
    clinicId: string,
    patientId: string,
  ): Promise<boolean> {
    const count = await this.patientRepository.count({
      where: { id: patientId, clinicId, isArchived: false },
    });
    return count > 0;
  }

  /**
   * Search patients by criteria
   */
  async searchPatients(
    clinicId: string,
    searchTerm: string,
    limit: number = 20,
  ): Promise<PatientEntity[]> {
    return this.patientRepository
      .createQueryBuilder('patient')
      .leftJoinAndSelect('patient.user', 'user')
      .leftJoinAndSelect('patient.clinic', 'clinic')
      .where('patient.clinicId = :clinicId', { clinicId })
      .andWhere('patient.isArchived = false')
      .andWhere(
        'LOWER(user.firstName) LIKE LOWER(:searchTerm) OR LOWER(user.lastName) LIKE LOWER(:searchTerm) OR LOWER(user.phoneNumber) LIKE LOWER(:searchTerm)',
        { searchTerm: `%${searchTerm}%` },
      )
      .take(limit)
      .getMany();
  }

  /**
   * Attach user to patient (legacy method, kept for compatibility)
   */
  async attachUserToPatient(user_id: string): Promise<void> {
    await this.patientRepository
      .createQueryBuilder()
      .insert()
      .into(PatientEntity)
      .values({ userId: user_id })
      .execute();
  }
}