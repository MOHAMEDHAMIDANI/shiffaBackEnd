import { Injectable, BadRequestException, NotFoundException, ConflictException, Inject, forwardRef } from '@nestjs/common';
import { patientRepository } from './patient.repository';
import { CreatePatientDto } from './dto/create-patient.dto';
import { UpdatePatientDto } from './dto/update-patient.dto';
import { CreateClinicPatientDto } from './dto/create-clinic-patient.dto';
import { LinkPatientToUserDto } from './dto/link-patient-to-user.dto';
import { CreatePatientWithUserDto } from './dto/create-patient-with-user.dto';
import { PatientEntity } from './entity/patient.entity';
import { UserRepository } from 'src/user/user.repository';
import { role_type } from 'src/common/enum/all.enum';

@Injectable()
export class PatientService {
  constructor(
    private readonly patientRepository: patientRepository,
    @Inject(forwardRef(() => UserRepository))
    private readonly userRepository: UserRepository,
  ) {}

  /**
   * Create a new patient record linked to a user
   */
  async createPatient(createPatientDto: CreatePatientDto): Promise<PatientEntity> {
    if (!createPatientDto.userId) {
      throw new BadRequestException('userId is required for patient creation');
    }

    // Check if user already has a patient record
    const existingPatient = await this.patientRepository.findPatientByUserId(
      createPatientDto.userId,
    );
    if (existingPatient) {
      throw new ConflictException('This user already has a patient record');
    }

    const patient = await this.patientRepository.createPatient(createPatientDto);

    // Ensure the linked user has the PATIENT role
    await this.userRepository.update(createPatientDto.userId, {
      role: role_type.PATIENT,
    });

    return patient;
  }

  /**
   * Create a clinic-specific patient record
   * This creates a temporary patient record that is not linked to a user yet
   */
  async createClinicPatient(
    createClinicPatientDto: CreateClinicPatientDto,
  ): Promise<PatientEntity> {
    if (!createClinicPatientDto.clinicId) {
      throw new BadRequestException('clinicId is required for clinic patient creation');
    }

    return this.patientRepository.createClinicPatient(createClinicPatientDto);
  }

  /**
   * Get patient by ID
   */
  async getPatientById(patientId: string): Promise<PatientEntity> {
    const patient = await this.patientRepository.findPatientById(patientId);
    if (!patient) {
      throw new NotFoundException(`Patient with ID ${patientId} not found`);
    }
    return patient;
  }

  /**
   * Get patient by user ID
   */
  async getPatientByUserId(userId: string): Promise<PatientEntity> {
    const patient = await this.patientRepository.findPatientByUserId(userId);
    if (!patient) {
      throw new NotFoundException(`Patient record not found for user ${userId}`);
    }
    return patient;
  }

  /**
   * Get all clinic patients with optional pagination
   */
  async getClinicPatients(
    clinicId: string,
    page?: number,
    limit?: number,
  ): Promise<{ data: PatientEntity[]; total?: number }> {
    if (page && limit) {
      return this.patientRepository.findPatientsByClinicIdPaginated(
        clinicId,
        page,
        limit,
      );
    }

    const data = await this.patientRepository.findPatientsByClinicId(clinicId);
    return { data };
  }

  /**
   * Update patient information
   */
  async updatePatient(
    patientId: string,
    updatePatientDto: UpdatePatientDto,
  ): Promise<PatientEntity> {
    const patient = await this.getPatientById(patientId);

    // Prevent changing userId if already linked
    if (updatePatientDto.userId && updatePatientDto.userId !== patient.userId) {
      throw new BadRequestException(
        'Cannot change userId of an existing patient record',
      );
    }

    return this.patientRepository.updatePatient(patientId, updatePatientDto);
  }

  /**
   * Soft delete (archive) a patient record
   * This maintains audit trail and prevents accidental data loss
   */
  async archivePatient(patientId: string): Promise<void> {
    await this.getPatientById(patientId);
    await this.patientRepository.archivePatient(patientId);
  }

  /**
   * Restore an archived patient record
   */
  async restorePatient(patientId: string): Promise<void> {
    const patient = await this.patientRepository.findPatientById(patientId);
    if (!patient) {
      throw new NotFoundException(`Patient with ID ${patientId} not found`);
    }
    if (!patient.isArchived) {
      throw new BadRequestException(
        `Patient with ID ${patientId} is not archived`,
      );
    }
    await this.patientRepository.restorePatient(patientId);
  }

  /**
   * Link a clinic patient record to an existing user account
   * Process:
   * 1. Validate clinic patient exists
   * 2. Check user exists and has USER or PATIENT role
   * 3. Check if user already has a patient record (if yes, merge or reject based on policy)
   * 4. Link clinic patient to user
   * 5. Archive clinic temporary patient or migrate data
   */
  async linkPatientToUser(
    linkPatientToUserDto: LinkPatientToUserDto,
  ): Promise<PatientEntity> {
    const { patientId, userId } = linkPatientToUserDto;

    // Validate clinic patient exists
    const clinicPatient = await this.getPatientById(patientId);
    if (!clinicPatient.clinicId) {
      throw new BadRequestException(
        'Only clinic-created patient records can be linked to users',
      );
    }

    // Check if user already has a patient record
    const existingPatient = await this.patientRepository.findPatientByUserId(userId);
    if (existingPatient) {
      throw new ConflictException(
        'User already has a patient record. Consider merging records instead.',
      );
    }

    // Link the patient to the user
    const linkedPatient = await this.patientRepository.linkPatientToUser(
      patientId,
      userId,
    );
    //TODO: shold be removed after testing, this is to ensure that the linked user has the PATIENT role, but ideally this should be handled in the user service when creating/updating users
    // Ensure the linked user has the PATIENT role
    await this.userRepository.update(userId, {
      role: role_type.PATIENT,
    });

    return linkedPatient;
  }

  /**
   * Merge a clinic patient with an existing user's patient record
   * This is used when a clinic patient needs to be merged with user data
   */
  async mergeClinicPatientWithUser(
    clinicPatientId: string,
    userId: string,
  ): Promise<PatientEntity> {
    const clinicPatient = await this.getPatientById(clinicPatientId);
    const existingPatient = await this.patientRepository.findPatientByUserId(userId);

    if (!clinicPatient.clinicId) {
      throw new BadRequestException(
        'Source patient must be a clinic-created record',
      );
    }

    if (!existingPatient) {
      throw new NotFoundException(
        `No patient record found for user ${userId}`,
      );
    }

    // Merge clinic patient data into user's patient record
    const mergedData = this.mergePatientData(existingPatient, clinicPatient);
    // Convert Date to string for DTO
    const updateDto: UpdatePatientDto = {
      dateOfBirth: mergedData.dateOfBirth ? (mergedData.dateOfBirth instanceof Date ? mergedData.dateOfBirth.toISOString().split('T')[0] : mergedData.dateOfBirth) : undefined,
      gender: mergedData.gender,
      bloodType: mergedData.bloodType,
      height: mergedData.height,
      weight: mergedData.weight,
      allergies: mergedData.allergies,
      chronicConditions: mergedData.chronicConditions,
      address: mergedData.address,
      emergencyContactName: mergedData.emergencyContactName,
      emergencyContactPhone: mergedData.emergencyContactPhone,
      longitude: mergedData.longitude,
      latitude: mergedData.latitude,
    };
    const updatedPatient = await this.patientRepository.updatePatient(
      existingPatient.id,
      updateDto,
    );

    // Archive the clinic patient record
    await this.patientRepository.archivePatient(clinicPatientId);

    return updatedPatient;
  }

  /**
   * Unlink a patient from a user (keeps clinic record if it exists)
   */
  async unlinkPatientFromUser(patientId: string): Promise<PatientEntity> {
    const patient = await this.getPatientById(patientId);
    if (!patient.userId) {
      throw new BadRequestException('Patient is not linked to any user');
    }

    return this.patientRepository.unlinkPatientFromUser(patientId);
  }

  /**
   * Check if clinic has access to patient
   */
  async doesClinicHavePatient(
    clinicId: string,
    patientId: string,
  ): Promise<boolean> {
    return this.patientRepository.doesClinicHavePatient(clinicId, patientId);
  }

  /**
   * Search patients in a clinic
   */
  async searchClinicPatients(
    clinicId: string,
    searchTerm: string,
    limit?: number,
  ): Promise<PatientEntity[]> {
    if (!searchTerm || searchTerm.trim().length === 0) {
      throw new BadRequestException('Search term is required');
    }

    return this.patientRepository.searchPatients(
      clinicId,
      searchTerm,
      limit || 20,
    );
  }

  /**
   * Create a user and a patient record simultaneously (used by clinics).
   *
   * Flow:
   * 1. Check that no user with the same email / phone already exists
   * 2. Create the user with role USER
   * 3. Create a patient record linked to both the new user and the clinic
   */
  async createPatientWithUser(
    dto: CreatePatientWithUserDto,
  ): Promise<{ user: any; patient: PatientEntity }> {
    // 1 – Validate no duplicate user
    const existingUser = await this.userRepository.findOneByEmailOrPhone(
      dto.user.email,
      dto.user.phoneNumber,
    );
    if (existingUser) {
      throw new ConflictException(
        'A user with this email or phone number already exists',
      );
    }

    // 2 – Create the user with PATIENT role
    const newUser = await this.userRepository.create({
      email: dto.user.email,
      phoneNumber: dto.user.phoneNumber,
      firstName: dto.user.firstName,
      lastName: dto.user.lastName,
      otp: null,
      role: role_type.PATIENT,
    });

    // 3 – Create the patient linked to user + clinic
    const patient = await this.patientRepository.createPatient({
      userId: newUser.id,
      clinicId: dto.clinicId,
      firstName: dto.user.firstName,
      lastName: dto.user.lastName,
      dateOfBirth: dto.dateOfBirth,
      gender: dto.gender,
      bloodType: dto.bloodType,
      height: dto.height,
      weight: dto.weight,
      allergies: dto.allergies,
      chronicConditions: dto.chronicConditions,
      longitude: dto.longitude,
      latitude: dto.latitude,
      address: dto.address,
      emergencyContactName: dto.emergencyContactName,
      emergencyContactPhone: dto.emergencyContactPhone,
      emergencyContactRelation: dto.emergencyContactRelation,
      documentConsent: dto.documentConsent,
    });

    return { user: newUser, patient };
  }

  /**
   * Helper method to merge patient data
   * Priority: Keep user patient data, fill missing fields from clinic patient
   */
  private mergePatientData(
    userPatient: PatientEntity,
    clinicPatient: PatientEntity,
  ): Partial<PatientEntity> {
    const merged: Partial<PatientEntity> = {};

    // Only fill fields that are null/undefined in user patient
    if (!userPatient.dateOfBirth && clinicPatient.dateOfBirth) {
      merged.dateOfBirth = clinicPatient.dateOfBirth;
    }
    if (!userPatient.gender && clinicPatient.gender) {
      merged.gender = clinicPatient.gender;
    }
    if (!userPatient.bloodType && clinicPatient.bloodType) {
      merged.bloodType = clinicPatient.bloodType;
    }
    if (!userPatient.height && clinicPatient.height) {
      merged.height = clinicPatient.height;
    }
    if (!userPatient.weight && clinicPatient.weight) {
      merged.weight = clinicPatient.weight;
    }
    if (!userPatient.allergies?.length && clinicPatient.allergies?.length) {
      merged.allergies = clinicPatient.allergies;
    }
    if (!userPatient.chronicConditions?.length && clinicPatient.chronicConditions?.length) {
      merged.chronicConditions = clinicPatient.chronicConditions;
    }
    if (!userPatient.address && clinicPatient.address) {
      merged.address = clinicPatient.address;
    }
    if (!userPatient.longitude && clinicPatient.longitude) {
      merged.longitude = clinicPatient.longitude;
    }
    if (!userPatient.latitude && clinicPatient.latitude) {
      merged.latitude = clinicPatient.latitude;
    }
    if (!userPatient.emergencyContactName && clinicPatient.emergencyContactName) {
      merged.emergencyContactName = clinicPatient.emergencyContactName;
    }
    if (!userPatient.emergencyContactPhone && clinicPatient.emergencyContactPhone) {
      merged.emergencyContactPhone = clinicPatient.emergencyContactPhone;
    }
    if (!userPatient.emergencyContactRelation && clinicPatient.emergencyContactRelation) {
      merged.emergencyContactRelation = clinicPatient.emergencyContactRelation;
    }

    return merged;
  }
}
