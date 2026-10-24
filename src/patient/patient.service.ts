import {
  Injectable,
  BadRequestException,
  NotFoundException,
  ConflictException,
  Inject,
  Optional,
  forwardRef,
  Logger,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { patientRepository } from './patient.repository';
import { CreatePatientDto } from './dto/create-patient.dto';
import { UpdatePatientDto } from './dto/update-patient.dto';
import { CreateClinicPatientDto } from './dto/create-clinic-patient.dto';
import { LinkPatientToUserDto } from './dto/link-patient-to-user.dto';
import { CreatePatientWithUserDto } from './dto/create-patient-with-user.dto';
import { PatientEntity } from './entity/patient.entity';
import { UserRepository } from 'src/user/user.repository';
import { MedicalDocumentRepository } from 'src/medical_document/medical_document.repository';
import { MedicalRecordRepository } from 'src/medical_record/medical_record.repository';
import { PrescriptionEntity } from 'src/prescription/entity/prescription.entity';
import { role_type, notification_category } from 'src/common/enum/all.enum';
import { ClinicBranchRepository } from 'src/clinic_branch/clinic_branch.repository';

import { PatientsGateway } from './patients.gateway';

import { EmailChannel } from 'src/notification/channels/email.channel';

@Injectable()
export class PatientService {
  private readonly logger = new Logger(PatientService.name);

  constructor(
    private readonly patientRepository: patientRepository,
    @Inject(forwardRef(() => UserRepository))
    private readonly userRepository: UserRepository,
    private readonly documentRepository: MedicalDocumentRepository,
    private readonly recordRepository: MedicalRecordRepository,
    private readonly clinicBranchRepository: ClinicBranchRepository,
    private readonly emailChannel: EmailChannel,
    @InjectRepository(PrescriptionEntity)
    private readonly prescriptionRepo: Repository<PrescriptionEntity>,
    @Optional()
    private readonly patientsGateway?: PatientsGateway,
  ) {}

  /**
   * Create a new patient record linked to a user
   */
  async createPatient(
    createPatientDto: CreatePatientDto,
  ): Promise<PatientEntity> {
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

    const patient =
      await this.patientRepository.createPatient(createPatientDto);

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
    actorUserId?: string,
  ): Promise<PatientEntity> {
    if (!createClinicPatientDto.clinicId) {
      throw new BadRequestException(
        'clinicId is required for clinic patient creation',
      );
    }

    const patient = await this.patientRepository.createClinicPatient(
      createClinicPatientDto,
    );

    // Resolve a valid Branch ID for the junction table (avoid FK 500 errors)
    const branchId = await this.resolveToBranchId(
      createClinicPatientDto.clinicId,
    );

    // Add junction table entry for multi-clinic support
    await this.patientRepository.addClinicAssociation(patient.id, branchId);

    // Add doctor association if provided
    if (createClinicPatientDto.doctorId) {
      await this.patientRepository.addDoctorAssociation(
        patient.id,
        createClinicPatientDto.doctorId,
        branchId,
      );
    }

    // Emit real-time event AFTER successful DB commit
    this.patientsGateway?.emitPatientEvent('patient:created', {
      patientId: patient.id,
      clinicId: createClinicPatientDto.clinicId,
      branchId: branchId || undefined,
      doctorId: createClinicPatientDto.doctorId,
      patientName: `${patient.firstName} ${patient.lastName}`.trim(),
      hasAccount: false,
      actorUserId,
    });

    return patient;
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
      throw new NotFoundException(
        `Patient record not found for user ${userId}`,
      );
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
    doctorId?: string,
  ): Promise<{ data: PatientEntity[]; total?: number }> {
    const branchIds = await this.getClinicBranchIds(clinicId);

    if (page && limit) {
      return this.patientRepository.findPatientsByClinicIdPaginated(
        clinicId,
        page,
        limit,
        doctorId,
        branchIds,
      );
    }

    const data = await this.patientRepository.findPatientsByClinicId(
      clinicId,
      branchIds,
    );
    return { data };
  }

  /**
   * Update patient information
   */
  async updatePatient(
    patientId: string,
    updatePatientDto: UpdatePatientDto,
    actorUserId?: string,
  ): Promise<PatientEntity> {
    const patient = await this.getPatientById(patientId);

    // Prevent changing userId if already linked
    if (updatePatientDto.userId && updatePatientDto.userId !== patient.userId) {
      throw new BadRequestException(
        'Cannot change userId of an existing patient record',
      );
    }

    const updated = await this.patientRepository.updatePatient(patientId, updatePatientDto);

    // Gather all linked clinics, branches, and doctors for full broadcast coverage
    const branchIds = new Set<string>();
    const clinicIds = new Set<string>();

    if (updated.branchId) {
      branchIds.add(updated.branchId);
    }

    try {
      const associatedBranchIds = await this.patientRepository.getClinicIdsForPatient(updated.id);
      associatedBranchIds.forEach((bId) => branchIds.add(bId));

      for (const bId of branchIds) {
        const branch = await this.clinicBranchRepository.findById(bId);
        if (branch?.clinicId) clinicIds.add(branch.clinicId);
      }
    } catch (e: any) {
      this.logger.warn(`Failed resolving branches/clinics for patient update event: ${e.message}`);
    }

    let doctorIds: string[] = [];
    try {
      doctorIds = await this.patientRepository.getDoctorIdsForPatient(updated.id);
    } catch (e: any) {
      this.logger.warn(`Failed resolving doctors for patient update event: ${e.message}`);
    }

    const payloadBase = {
      patientId: updated.id,
      patientName: `${updated.firstName} ${updated.lastName}`.trim(),
      hasAccount: !!updated.userId,
      actorUserId,
    };

    // Emit to patient's own room
    this.patientsGateway?.emitPatientEvent('patient:updated', payloadBase);

    // Emit to all affiliated clinics
    for (const cId of clinicIds) {
      this.patientsGateway?.emitPatientEvent('patient:updated', {
        ...payloadBase,
        clinicId: cId,
      });
    }

    // Emit to all affiliated branches
    for (const bId of branchIds) {
      this.patientsGateway?.emitPatientEvent('patient:updated', {
        ...payloadBase,
        branchId: bId,
      });
    }

    // Emit to all assigned doctors
    for (const docId of doctorIds) {
      this.patientsGateway?.emitPatientEvent('patient:updated', {
        ...payloadBase,
        doctorId: docId,
      });
    }

    return updated;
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
    const oldClinicIds =
      await this.patientRepository.getClinicIdsForPatient(patientId);

    if (!clinicPatient.branchId && oldClinicIds.length === 0) {
      throw new BadRequestException(
        'Only clinic-created patient records can be linked to users',
      );
    }

    // Check if user already has a patient record — auto-merge if so
    const existingPatient =
      await this.patientRepository.findPatientByUserId(userId);
    if (existingPatient) {
      this.logger.log(
        `User ${userId} already has patient ${existingPatient.id} — auto-merging clinic patient ${patientId}`,
      );

      // Merge clinic patient data into existing user patient record
      const mergedData = this.mergePatientData(existingPatient, clinicPatient);
      const updateDto: UpdatePatientDto = {
        dateOfBirth: mergedData.dateOfBirth
          ? mergedData.dateOfBirth instanceof Date
            ? mergedData.dateOfBirth.toISOString().split('T')[0]
            : mergedData.dateOfBirth
          : undefined,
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
      await this.patientRepository.updatePatient(existingPatient.id, updateDto);

      // Migrate documents, records & prescriptions from clinic patient to the user
      try {
        const migratedDocs =
          await this.documentRepository.migrateDocumentsToUser(
            patientId,
            userId,
          );
        const migratedRecords =
          await this.recordRepository.migrateRecordsToUser(patientId, userId);
        const migratedRx = await this.prescriptionRepo.update(
          { patientId, userId: null as any },
          { userId },
        );
        this.logger.log(
          `Migrated ${migratedDocs} documents, ${migratedRecords} records and ${migratedRx.affected ?? 0} prescriptions from clinic patient ${patientId} to user ${userId}`,
        );
      } catch (error: any) {
        this.logger.error(
          `Failed to migrate data during merge for patient ${patientId}: ${error.message}`,
        );
      }

      // Add clinic association via junction table (multi-clinic support)
      // The existing patient now belongs to this clinic too
      if (clinicPatient.branchId) {
        await this.patientRepository.addClinicAssociation(
          existingPatient.id,
          clinicPatient.branchId,
        );
      }

      // Also preserve any existing clinic associations from the clinic patient
      try {
        const oldClinicIds =
          await this.patientRepository.getClinicIdsForPatient(patientId);
        for (const cid of oldClinicIds) {
          await this.patientRepository.addClinicAssociation(
            existingPatient.id,
            cid,
          );
        }
      } catch (error: any) {
        this.logger.warn(
          `Failed to migrate clinic associations: ${error.message}`,
        );
      }

      // Archive the clinic patient record (it's now merged)
      await this.patientRepository.archivePatient(patientId);

      // Return the updated existing patient
      return this.getPatientById(existingPatient.id);
    }

    // Link the patient to the user
    const linkedPatient = await this.patientRepository.linkPatientToUser(
      patientId,
      userId,
    );

    // Ensure the linked user has the PATIENT role
    await this.userRepository.update(userId, {
      role: role_type.PATIENT,
    });

    // Add clinic association via junction table
    if (clinicPatient.branchId) {
      await this.patientRepository.addClinicAssociation(
        patientId,
        clinicPatient.branchId,
      );
    }

    // Migrate documents, records & prescriptions from patientId to the new userId
    try {
      const migratedDocs = await this.documentRepository.migrateDocumentsToUser(
        patientId,
        userId,
      );
      const migratedRecords = await this.recordRepository.migrateRecordsToUser(
        patientId,
        userId,
      );
      const migratedRx = await this.prescriptionRepo.update(
        { patientId, userId: null as any },
        { userId },
      );
      this.logger.log(
        `Migrated ${migratedDocs} documents, ${migratedRecords} records and ${migratedRx.affected ?? 0} prescriptions from patient ${patientId} to user ${userId}`,
      );
    } catch (error: any) {
      this.logger.error(
        `Failed to migrate data for patient ${patientId} to user ${userId}: ${error.message}`,
      );
    }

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
    const existingPatient =
      await this.patientRepository.findPatientByUserId(userId);
    const oldClinicIds =
      await this.patientRepository.getClinicIdsForPatient(clinicPatientId);

    if (!clinicPatient.branchId && oldClinicIds.length === 0) {
      throw new BadRequestException(
        'Source patient must be a clinic-created record',
      );
    }

    if (!existingPatient) {
      throw new NotFoundException(`No patient record found for user ${userId}`);
    }

    // Merge clinic patient data into user's patient record
    const mergedData = this.mergePatientData(existingPatient, clinicPatient);
    // Convert Date to string for DTO
    const updateDto: UpdatePatientDto = {
      dateOfBirth: mergedData.dateOfBirth
        ? mergedData.dateOfBirth instanceof Date
          ? mergedData.dateOfBirth.toISOString().split('T')[0]
          : mergedData.dateOfBirth
        : undefined,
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

    // Add clinic association via junction table (multi-clinic support)
    if (clinicPatient.branchId) {
      await this.patientRepository.addClinicAssociation(
        existingPatient.id,
        clinicPatient.branchId,
      );
    }

    // Preserve any other clinic associations from the clinic patient
    try {
      const oldClinicIds =
        await this.patientRepository.getClinicIdsForPatient(clinicPatientId);
      for (const cid of oldClinicIds) {
        await this.patientRepository.addClinicAssociation(
          existingPatient.id,
          cid,
        );
      }
    } catch (error: any) {
      this.logger.warn(
        `Failed to migrate clinic associations: ${error.message}`,
      );
    }

    // Migrate documents, records & prescriptions from clinic patient to the user
    // (mergeClinicPatientWithUser previously skipped this step)
    try {
      const migratedDocs = await this.documentRepository.migrateDocumentsToUser(
        clinicPatientId,
        userId,
      );
      const migratedRecords = await this.recordRepository.migrateRecordsToUser(
        clinicPatientId,
        userId,
      );
      const migratedRx = await this.prescriptionRepo.update(
        { patientId: clinicPatientId, userId: null as any },
        { userId },
      );
      this.logger.log(
        `mergeClinicPatientWithUser: Migrated ${migratedDocs} docs, ${migratedRecords} records and ${migratedRx.affected ?? 0} prescriptions for patient ${clinicPatientId}`,
      );
    } catch (error: any) {
      this.logger.error(
        `Failed to migrate data during mergeClinicPatientWithUser for patient ${clinicPatientId}: ${error.message}`,
      );
    }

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
    doctorId?: string,
  ): Promise<PatientEntity[]> {
    if (!searchTerm || searchTerm.trim().length === 0) {
      throw new BadRequestException('Search term is required');
    }

    const ids = await this.getClinicBranchIds(clinicId);

    return this.patientRepository.searchPatients(
      clinicId,
      searchTerm,
      limit || 20,
      doctorId,
      ids,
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
    actorUserId?: string,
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

    // Resolve a valid Branch ID for the junction table
    const branchId = await this.resolveToBranchId(dto.clinicId);

    // Add junction table entry for multi-clinic support
    let clinicName = 'Shiffa Clinic';
    if (branchId) {
      await this.patientRepository.addClinicAssociation(patient.id, branchId);

      const branch = await this.clinicBranchRepository.findById(branchId);
      if (branch && branch.clinic) {
        clinicName = branch.clinic.name;
      }
    }

    // Add doctor association if provided
    if (dto.doctorId) {
      await this.patientRepository.addDoctorAssociation(
        patient.id,
        dto.doctorId,
        branchId,
      );
    }

    // Send a welcome email to the newly created patient
    if (newUser.email) {
      const loginUrl = 'https://app.shiffa.online/login'; // Adjust to your actual frontend URL if needed
      this.emailChannel
        .send({
          userId: newUser.id,
          notificationId: `welcome-${newUser.id}`,
          email: newUser.email,
          title: 'Bienvenue sur Shiffa !',
          message: `La clinique ${clinicName} a créé un compte patient pour vous sur Shiffa.`,
          category: notification_category.REGISTRATION_COMPLETE,
          data: {
            firstName: newUser.firstName,
            clinicName: clinicName,
            loginUrl,
            year: new Date().getFullYear(),
          },
        })
        .catch((err) =>
          this.logger.error(
            `Welcome email fire-and-forget failed: ${err.message}`,
          ),
        );
    }

    // Emit real-time event AFTER successful DB commit
    this.patientsGateway?.emitPatientEvent('patient:created', {
      patientId: patient.id,
      clinicId: dto.clinicId,
      branchId: branchId || undefined,
      doctorId: dto.doctorId,
      patientName: `${patient.firstName} ${patient.lastName}`.trim(),
      hasAccount: true,
      actorUserId,
    });

    return { user: newUser, patient };
  }

  /**
   * Link an existing user (found globally) to a clinic.
   * Creates a patient profile if they don't have one
   */
  async linkExistingUserToClinic(
    userId: string,
    clinicId?: string,
    branchId?: string,
    doctorId?: string,
    actorUserId?: string,
  ): Promise<PatientEntity> {
    const user = await this.userRepository.findOneById(userId);
    if (!user) {
      throw new NotFoundException('User not found');
    }

    let patient = await this.patientRepository.findPatientByUserId(userId);

    if (!patient) {
      patient = await this.patientRepository.createPatient({
        userId: user.id,
        clinicId: clinicId || null,
        firstName: user.firstName,
        lastName: user.lastName,
      });
    }

    if (clinicId || branchId) {
      const resolvedBranchId =
        branchId || (clinicId ? await this.resolveToBranchId(clinicId) : null);
      if (resolvedBranchId) {
        await this.patientRepository.addClinicAssociation(
          patient.id,
          resolvedBranchId,
        );
        if (doctorId) {
          await this.patientRepository.addDoctorAssociation(
            patient.id,
            doctorId,
            resolvedBranchId,
          );
        }
      }
    } else if (doctorId) {
      // Standalone doctor (no clinic) — still create the doctor↔patient link
      await this.patientRepository.addDoctorAssociation(patient.id, doctorId);
    }

    const finalPatient = await this.patientRepository.findPatientById(patient.id);

    // Emit real-time event AFTER successful DB commit
    this.patientsGateway?.emitPatientEvent('patient:created', {
      patientId: finalPatient.id,
      clinicId: clinicId || undefined,
      branchId: branchId || undefined,
      doctorId: doctorId,
      patientName: `${finalPatient.firstName} ${finalPatient.lastName}`.trim(),
      hasAccount: true,
      actorUserId,
    });

    return finalPatient;
  }

  /**
   * Create a new user account for an existing clinic patient and link them.
   * Also migrates any existing documents/records from patientId to the new user.
   */
  async createAccountForPatient(
    patientId: string,
    phoneNumber: string,
    email?: string,
  ): Promise<{ user: any; patient: PatientEntity }> {
    // 1 – Validate the patient exists and has no user yet
    const patient = await this.getPatientById(patientId);
    if (patient.userId) {
      throw new ConflictException(
        'This patient already has a linked user account',
      );
    }

    // 2 – Check no duplicate user with this phone/email
    const existingUser = await this.userRepository.findOneByEmailOrPhone(
      email || '',
      phoneNumber,
    );
    if (existingUser) {
      throw new ConflictException(
        'A user with this phone number or email already exists',
      );
    }

    // 3 – Create the user
    const newUser = await this.userRepository.create({
      email: email || null,
      phoneNumber,
      firstName: patient.firstName || 'Patient',
      lastName: patient.lastName || '',
      otp: null,
      role: role_type.PATIENT,
    });

    // 4 – Link the patient to the new user
    const linkedPatient = await this.patientRepository.linkPatientToUser(
      patientId,
      newUser.id,
    );
    await this.userRepository.update(newUser.id, { role: role_type.PATIENT });

    // Add clinic association via junction table
    if (patient.branchId) {
      await this.patientRepository.addClinicAssociation(
        patientId,
        patient.branchId,
      );
    }

    // 5 – Migrate documents, records & prescriptions
    try {
      const migratedDocs = await this.documentRepository.migrateDocumentsToUser(
        patientId,
        newUser.id,
      );
      const migratedRecords = await this.recordRepository.migrateRecordsToUser(
        patientId,
        newUser.id,
      );
      const migratedRx = await this.prescriptionRepo.update(
        { patientId, userId: null as any },
        { userId: newUser.id },
      );
      this.logger.log(
        `createAccountForPatient: Migrated ${migratedDocs} docs, ${migratedRecords} records and ${migratedRx.affected ?? 0} prescriptions for patient ${patientId}`,
      );
    } catch (error: any) {
      this.logger.error(
        `Failed to migrate data for patient ${patientId}: ${error.message}`,
      );
    }

    return { user: newUser, patient: linkedPatient };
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
    if (
      !userPatient.chronicConditions?.length &&
      clinicPatient.chronicConditions?.length
    ) {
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
    if (
      !userPatient.emergencyContactName &&
      clinicPatient.emergencyContactName
    ) {
      merged.emergencyContactName = clinicPatient.emergencyContactName;
    }
    if (
      !userPatient.emergencyContactPhone &&
      clinicPatient.emergencyContactPhone
    ) {
      merged.emergencyContactPhone = clinicPatient.emergencyContactPhone;
    }
    if (
      !userPatient.emergencyContactRelation &&
      clinicPatient.emergencyContactRelation
    ) {
      merged.emergencyContactRelation = clinicPatient.emergencyContactRelation;
    }

    return merged;
  }

  /**
   * Get all clinic IDs associated with a patient
   */
  async getClinicIdsForPatient(patientId: string): Promise<string[]> {
    return this.patientRepository.getClinicIdsForPatient(patientId);
  }

  /**
   * Add a clinic association for a patient (multi-clinic)
   */
  async addClinicAssociation(
    patientId: string,
    clinicId: string,
  ): Promise<void> {
    await this.patientRepository.addClinicAssociation(patientId, clinicId);
  }

  /**
   * Find a user by phone number or email, restricted to USER role only.
   * Returns basic user info (id, name, phone, email) or null.
   */
  async findUserByContact(contact: string): Promise<{
    id: string;
    firstName: string;
    lastName: string;
    phoneNumber: string;
    email: string;
  } | null> {
    if (!contact || contact.trim().length < 3) {
      throw new BadRequestException('Contact must be at least 3 characters');
    }
    const trimmed = contact.trim();
    const isEmail = trimmed.includes('@');

    let user;
    if (isEmail) {
      user = await this.userRepository.findOneByEmail(trimmed);
    } else {
      // Treat as phone – ensure it has country code and NO '+' since the DB uses '213'
      let phone = trimmed.replace(/^\+/, '');
      if (!phone.startsWith('213')) phone = `213${phone}`;
      try {
        user = await this.userRepository.findOneByphoneNumber(phone);
      } catch {
        // findOneByphoneNumber throws if not found
        user = null;
      }
    }

    if (!user) return null;
    if (user.role !== role_type.USER && user.role !== role_type.PATIENT)
      return null;

    return {
      id: user.id,
      firstName: user.firstName,
      lastName: user.lastName,
      phoneNumber: user.phoneNumber,
      email: user.email,
    };
  }

  /**
   * Cross-clinic/cross-branch patient-doctor link.
   * Creates:
   *   1. patient_clinic entry → patient can be seen in that branch
   *   2. patient_doctor entry → doctor sees the patient in their list
   *
   * Idempotent – safe to call on every appointment booking or chat initiation.
   */
  async linkPatientWithDoctor(
    patientId: string,
    doctorId: string,
    branchId: string,
    relationship?: string,
  ): Promise<{ clinicLink: any; doctorLink: any }> {
    const patient = await this.patientRepository.findPatientById(patientId);
    if (!patient) {
      throw new NotFoundException(`Patient ${patientId} not found`);
    }

    // 1. Link patient to the branch (clinic association)
    const clinicLink = await this.patientRepository.addClinicAssociation(
      patientId,
      branchId,
    );

    // 2. Link patient to the doctor
    const doctorLink = await this.patientRepository.addDoctorAssociation(
      patientId,
      doctorId,
      branchId,
    );

    this.logger.log(
      `Cross-clinic link created: patient ${patientId} ↔ doctor ${doctorId} at branch ${branchId}`,
    );

    return { clinicLink, doctorLink };
  }

  /**
   * Get all patients associated with a specific doctor (Global View)
   */
  async getDoctorPatients(doctorId: string): Promise<PatientEntity[]> {
    return this.patientRepository.findPatientsByDoctorId(doctorId);
  }

  /**
   * Helper: Resolves an ID (Clinic or Branch) to a valid Branch ID.
   * If it's a Clinic ID, returns the first (main) branch.
   */
  private async resolveToBranchId(id: string): Promise<string> {
    if (!id) return id;

    // Check if it's already a branch
    const branch = await this.clinicBranchRepository.findById(id);
    if (branch) return id;

    // If not, treat as Clinic ID and find its branches
    const clinicBranches =
      await this.clinicBranchRepository.findAllWithClinic();
    const branchForClinic = clinicBranches.find((b) => b.clinicId === id);

    if (branchForClinic) return branchForClinic.id;

    return id; // Fallback to original
  }

  /**
   * Helper: Resolves an ID to all active branch IDs for that clinic.
   * Returns [id] if it's already a branch.
   */
  private async getClinicBranchIds(id: string): Promise<string[]> {
    if (!id) return [];

    // Check if it's a branch
    const branch = await this.clinicBranchRepository.findById(id);
    if (branch) return [id];

    // If not, find all branches for this clinicId
    const clinicBranches =
      await this.clinicBranchRepository.findAllWithClinic();
    const branchIds = clinicBranches
      .filter((b) => b.clinicId === id && b.isActive)
      .map((b) => b.id);

    return branchIds.length > 0 ? branchIds : [id];
  }
}
