import { Repository } from 'typeorm';
import { PatientEntity } from './entity/patient.entity';
import { PatientClinicEntity } from './entity/patient-clinic.entity';
import { PatientDoctorEntity } from './entity/patient-doctor.entity';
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
    @InjectRepository(PatientDoctorEntity)
    private readonly patientDoctorRepository: Repository<PatientDoctorEntity>,
  ) {}

  /**
   * Create a new patient record (linked to user)
   */
  async createPatient(
    createPatientDto: CreatePatientDto,
  ): Promise<PatientEntity> {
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
  async findPatientsByClinicId(
    clinicId: string,
    branchIds?: string[],
  ): Promise<PatientEntity[]> {
    const ids = branchIds && branchIds.length > 0 ? branchIds : [clinicId];

    return this.patientRepository
      .createQueryBuilder('patient')
      .leftJoinAndSelect('patient.user', 'user')
      .leftJoinAndSelect('patient.branch', 'branch')
      .leftJoin(
        'patient_clinic',
        'pc',
        'pc.patient_id = patient.id AND pc.branch_id IN (:...ids) AND pc.isActive = true',
        { ids },
      )
      .where('patient.isArchived = false')
      .andWhere('(patient.branch_id IN (:...ids) OR pc.id IS NOT NULL)', {
        ids,
      })
      .orderBy('patient.createdAt', 'DESC')
      .getMany();
  }

  /**
   * Find all patients for a clinic with pagination (junction table OR legacy clinicId)
   * Supports optional filtering by doctorId
   */
  async findPatientsByClinicIdPaginated(
    clinicId: string,
    page: number = 1,
    limit: number = 10,
    doctorId?: string,
    branchIds?: string[],
  ): Promise<{ data: PatientEntity[]; total: number }> {
    const ids = branchIds && branchIds.length > 0 ? branchIds : [clinicId];

    const qb = this.patientRepository
      .createQueryBuilder('patient')
      .leftJoinAndSelect('patient.user', 'user')
      .leftJoinAndSelect('patient.branch', 'branch')
      .leftJoinAndSelect('patient.patientDoctors', 'patientDoctors')
      .leftJoinAndSelect('patient.patientClinics', 'patientClinics')
      .leftJoinAndSelect('patientClinics.branch', 'pcBranch')
      .leftJoin(
        'patient_clinic',
        'pc',
        'pc.patient_id = patient.id AND pc.branch_id IN (:...ids) AND pc.isActive = true',
        { ids },
      )
      .where('patient.isArchived = false')
      .andWhere('(patient.branch_id IN (:...ids) OR pc.id IS NOT NULL)', {
        ids,
      });

    if (doctorId) {
      qb.andWhere(
        'patientDoctors.doctorId = :doctorId AND patientDoctors.isActive = true',
        { doctorId },
      );
    }

    qb.orderBy('patient.createdAt', 'DESC')
      .skip((page - 1) * limit)
      .take(limit);

    const [data, total] = await qb.getManyAndCount();
    return { data, total };
  }

  /**
   * Count unique patients for a list of branch IDs
   * Supports optional date filtering for analytics
   */
  async countPatientsByBranchIds(
    branchIds: string[],
    since?: Date,
    before?: Date,
  ): Promise<number> {
    if (!branchIds || branchIds.length === 0) return 0;

    const qb = this.patientRepository
      .createQueryBuilder('patient')
      .leftJoin(
        'patient_clinic',
        'pc',
        'pc.patient_id = patient.id AND pc.branch_id IN (:...ids) AND pc.isActive = true',
        { ids: branchIds },
      )
      .where('patient.isArchived = false')
      .andWhere('(patient.branch_id IN (:...ids) OR pc.id IS NOT NULL)', {
        ids: branchIds,
      });

    if (since) {
      qb.andWhere('patient.createdAt >= :since', { since });
    }
    if (before) {
      qb.andWhere('patient.createdAt <= :before', { before });
    }

    // Use select COUNT(DISTINCT patient.id) to ensure we don't double count if multiple pc records match
    qb.select('COUNT(DISTINCT patient.id)', 'count');

    const result = await qb.getRawOne();
    return parseInt(result?.count ?? '0', 10);
  }

  /**
   * Find all patients associated with a specific doctor across all branches
   */
  async findPatientsByDoctorId(doctorId: string): Promise<PatientEntity[]> {
    return this.patientRepository
      .createQueryBuilder('patient')
      .leftJoinAndSelect('patient.user', 'user')
      .leftJoinAndSelect('patient.branch', 'branch')
      .leftJoinAndSelect('patient.patientDoctors', 'patientDoctors')
      .leftJoinAndSelect('patient.patientClinics', 'patientClinics')
      .leftJoinAndSelect('patientClinics.branch', 'pcBranch')
      .where('patient.isArchived = false')
      .andWhere(
        'patientDoctors.doctorId = :doctorId AND patientDoctors.isActive = true',
        { doctorId },
      )
      .orderBy('patient.createdAt', 'DESC')
      .getMany();
  }

  /**
   * Count patients associated with a specific doctor
   */
  async countPatientsByDoctorId(doctorId: string): Promise<number> {
    return this.patientRepository
      .createQueryBuilder('patient')
      .leftJoin('patient.patientDoctors', 'patientDoctors')
      .where('patient.isArchived = false')
      .andWhere(
        'patientDoctors.doctorId = :doctorId AND patientDoctors.isActive = true',
        { doctorId },
      )
      .getCount();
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
   * Supports optional filtering by doctorId
   */
  async searchPatients(
    clinicId: string,
    searchTerm: string,
    limit: number = 20,
    doctorId?: string,
    branchIds?: string[],
  ): Promise<PatientEntity[]> {
    const ids = branchIds && branchIds.length > 0 ? branchIds : [clinicId];

    const qb = this.patientRepository
      .createQueryBuilder('patient')
      .leftJoinAndSelect('patient.user', 'user')
      .leftJoinAndSelect('patient.branch', 'branch')
      .leftJoinAndSelect('patient.patientDoctors', 'patientDoctors')
      .leftJoin(
        'patient_clinic',
        'pc',
        'pc.patient_id = patient.id AND pc.branch_id IN (:...ids) AND pc.isActive = true',
        { ids },
      )
      .where('patient.isArchived = false')
      .andWhere('(patient.branch_id IN (:...ids) OR pc.id IS NOT NULL)', {
        ids,
      });

    if (doctorId) {
      qb.andWhere(
        'patientDoctors.doctorId = :doctorId AND patientDoctors.isActive = true',
        { doctorId },
      );
    }

    qb.orderBy('patient.createdAt', 'DESC');

    // Fetch all relevant patients for this clinic/branch
    // This is required because patient.firstName is encrypted in the DB
    // and cannot be searched using a SQL LIKE clause.
    const allPatients = await qb.getMany();

    const term = searchTerm.toLowerCase();

    // Perform in-memory filtering
    const filtered = allPatients.filter((p) => {
      const uFirst = p.user?.firstName?.toLowerCase() || '';
      const uLast = p.user?.lastName?.toLowerCase() || '';
      const uPhone = p.user?.phoneNumber?.toLowerCase() || '';
      const pFirst = p.firstName?.toLowerCase() || '';
      const pLast = p.lastName?.toLowerCase() || '';

      return (
        uFirst.includes(term) ||
        uLast.includes(term) ||
        uPhone.includes(term) ||
        pFirst.includes(term) ||
        pLast.includes(term)
      );
    });

    return filtered.slice(0, limit);
  }

  /**
   * Add a doctor association for a patient
   */
  async addDoctorAssociation(
    patientId: string,
    doctorId: string,
    branchId?: string,
  ): Promise<PatientDoctorEntity> {
    const existing = await this.patientDoctorRepository.findOne({
      where: { patientId, doctorId, branchId },
    });
    if (existing) {
      if (!existing.isActive) {
        existing.isActive = true;
        return this.patientDoctorRepository.save(existing);
      }
      return existing;
    }
    const association = this.patientDoctorRepository.create({
      patientId,
      doctorId,
      branchId,
    });
    return this.patientDoctorRepository.save(association);
  }

  // ─── Multi-clinic junction table methods ───────────────────────────

  /**
   * Add a clinic association for a patient
   */
  async addClinicAssociation(
    patientId: string,
    branchId: string,
  ): Promise<PatientClinicEntity> {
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
    const association = this.patientClinicRepository.create({
      patientId,
      branchId,
    });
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
