import { Repository } from 'typeorm';
import { PatientEntity } from './entity/patient.entity';
import { PatientClinicEntity } from './entity/patient-clinic.entity';
import { InjectRepository } from '@nestjs/typeorm';
import { Injectable, Logger } from '@nestjs/common';
import { CreatePatientDto } from './dto/create-patient.dto';
import { UpdatePatientDto } from './dto/update-patient.dto';
import { CreateClinicPatientDto } from './dto/create-clinic-patient.dto';

@Injectable()
export class patientRepository {
  private readonly logger = new Logger('patientRepository');

  constructor(
    @InjectRepository(PatientEntity)
    private readonly patientRepository: Repository<PatientEntity>,
    @InjectRepository(PatientClinicEntity)
    private readonly patientClinicRepository: Repository<PatientClinicEntity>,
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
      relations: ['user', 'branch'],
    });
  }

  /**
   * Find patient by user ID
   */
  async findPatientByUserId(userId: string): Promise<PatientEntity | null> {
    return this.patientRepository.findOne({
      where: { userId, isArchived: false },
      relations: ['user', 'branch'],
    });
  }

  /**
   * Find all clinic patients (junction table OR legacy clinicId, excluding archived)
   */
  async findPatientsByClinicId(clinicId: string): Promise<PatientEntity[]> {
    return this.patientRepository
      .createQueryBuilder('patient')
      .leftJoinAndSelect('patient.user', 'user')
      .leftJoinAndSelect('patient.branch', 'branch')
      .leftJoin('patient_clinic', 'pc', 'pc.patient_id = patient.id AND pc.clinic_id = :clinicId AND pc.isActive = true', { clinicId })
      .where('patient.isArchived = false')
      .andWhere('(patient.clinicId = :clinicId OR pc.id IS NOT NULL)', { clinicId })
      .orderBy('patient.createdAt', 'DESC')
      .getMany();
  }

  /**
   * Find all patients for a clinic with pagination (junction table OR legacy clinicId)
   */
  async findPatientsByClinicIdPaginated(
    clinicId: string,
    page: number = 1,
    limit: number = 10,
  ): Promise<{ data: PatientEntity[]; total: number }> {
    const qb = this.patientRepository
      .createQueryBuilder('patient')
      .leftJoinAndSelect('patient.user', 'user')
      .leftJoinAndSelect('patient.branch', 'branch')
      .leftJoin('patient_clinic', 'pc', 'pc.patient_id = patient.id AND pc.branchId = :clinicId AND pc.isActive = true', { clinicId })
      .where('patient.isArchived = false')
      .andWhere('(patient.branchId = :clinicId OR pc.id IS NOT NULL)', { clinicId })
      .orderBy('patient.createdAt', 'DESC')
      .skip((page - 1) * limit)
      .take(limit);

    const [data, total] = await qb.getManyAndCount();
    console.log(`Fetched ${data.length} patients for clinic ${clinicId} (page ${page}/${Math.ceil(total / limit)})`);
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
   * Check if a clinic has access to a patient (via legacy clinicId OR junction table)
   */
  async doesClinicHavePatient(
    branchId: string,
    patientId: string,
  ): Promise<boolean> {
    // Check legacy clinicId first
    const legacyCount = await this.patientRepository.count({
      where: { id: patientId, branchId, isArchived: false },
    });
    if (legacyCount > 0) return true;

    // Check junction table
    const junctionCount = await this.patientClinicRepository.count({
      where: { patientId, branchId, isActive: true },
    });
    return junctionCount > 0;
  }

  /**
   * Search patients by criteria (using junction table + legacy clinicId)
   */
  async searchPatients(
    clinicId: string,
    searchTerm: string,
    limit: number = 20,
  ): Promise<PatientEntity[]> {
    return this.patientRepository
      .createQueryBuilder('patient')
      .leftJoinAndSelect('patient.user', 'user')
      .leftJoinAndSelect('patient.branch', 'branch')
      .leftJoin('patient_clinic', 'pc', 'pc.patient_id = patient.id AND pc.clinic_id = :clinicId AND pc.isActive = true', { clinicId })
      .where('patient.isArchived = false')
      .andWhere('(patient.clinicId = :clinicId OR pc.id IS NOT NULL)', { clinicId })
      .andWhere(
        '(LOWER(user.firstName) LIKE LOWER(:searchTerm) OR LOWER(user.lastName) LIKE LOWER(:searchTerm) OR LOWER(user.phoneNumber) LIKE LOWER(:searchTerm))',
        { searchTerm: `%${searchTerm}%` },
      )
      .take(limit)
      .getMany();
  }

  // ─── Multi-clinic junction table methods ───────────────────────────

  /**
   * Add a clinic association for a patient
   */
  async addClinicAssociation(patientId: string, branchId: string): Promise<PatientClinicEntity> {
    console.log(branchId)
    // Check if association already exists
    const existing = await this.patientClinicRepository.findOne({
      where: { patientId, branchId },
    });
    if (existing) {
      // Re-activate if it was deactivated
      if (!existing.isActive) {
        existing.isActive = true;
        return this.patientClinicRepository.save(existing);
      }
      return existing;
    }
    const association = this.patientClinicRepository.create({ patientId, branchId });
    return this.patientClinicRepository.save(association);
  }

  /**
   * Get all active clinic IDs for a patient
   */
  async getClinicIdsForPatient(patientId: string): Promise<string[]> {
    const associations = await this.patientClinicRepository.find({
      where: { patientId, isActive: true },
      select: ['branchId'],
    });
    return associations.map((a) => a.branchId);
  }

  /**
   * Check if a specific clinic has access to a patient via junction table
   */
  async hasClinicAccess(patientId: string, clinicId: string): Promise<boolean> {
    return this.doesClinicHavePatient(clinicId, patientId);
  }
}