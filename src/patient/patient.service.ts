import { extractAlgerianDigits } from 'src/common/utils/phone.util';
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
import { Repository, DataSource, In } from 'typeorm';
import { patientRepository, PatientListStatus } from './patient.repository';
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
import { VisitEntity } from 'src/visit/entity/visit.entity';
import { VisitLetterEntity } from 'src/visit/entity/visit_letter.entity';
import { NoteEntity } from 'src/note/entity/note.entity';
import { AncillaryOrderEntity } from 'src/orders/entity/ancillary_order.entity';
import { InpatientAdmissionEntity } from 'src/inpatient/entity/inpatient_admission.entity';
import { MedicalDocumentEntity } from 'src/medical_document/entity/medical_document.entity';
import { DocumentPermissionEntity } from 'src/document_permission/entity/document_permission.entity';
import { EmergencyAccessEntity } from 'src/document_permission/entity/emergency_access.entity';
import { RadiologyResultEntity } from 'src/orders/entity/radiology_result.entity';
import { LabResultEntity } from 'src/orders/entity/lab_result.entity';
import { RadiologyOrderDetailEntity } from 'src/orders/entity/radiology_order_detail.entity';
import { LabOrderDetailEntity } from 'src/orders/entity/lab_order_detail.entity';
import { PatientDocumentRequestEntity } from 'src/orders/entity/patient_document_request.entity';
import { ClinicEntity } from 'src/clinic/entity/clinic.entity';
import { role_type, notification_category, document_status } from 'src/common/enum/all.enum';
import { ClinicBranchRepository } from 'src/clinic_branch/clinic_branch.repository';

import { PatientsGateway } from './patients.gateway';

import { EmailChannel } from 'src/notification/channels/email.channel';
import { hasCareRelation, levelOf, RELATION_VISIBLE_LEVELS } from 'src/document_permission/access-rules';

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
    @Optional()
    private readonly dataSource?: DataSource,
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

    // The branch the patient was registered at: the one picked in the UI, else the
    // doctor's branch in this clinic, else the main branch (never "the newest one").
    const branchId = await this.pickBranchId(
      createClinicPatientDto.clinicId,
      createClinicPatientDto.branchId,
      createClinicPatientDto.doctorId,
    );

    const patient = await this.patientRepository.createClinicPatient({
      ...createClinicPatientDto,
      branchId: branchId || undefined,
    } as CreateClinicPatientDto);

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
    status: PatientListStatus = 'active',
  ): Promise<{ data: PatientEntity[]; total?: number }> {
    const branchIds = await this.getClinicBranchIds(clinicId);

    if ((page && limit) || status !== 'active') {
      return this.patientRepository.findPatientsByClinicIdPaginated(
        clinicId,
        page || 1,
        limit || 100,
        doctorId,
        branchIds,
        status,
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
  /**
   * opts.familyHandover: a dependent created by a guardian (no clinic yet) is
   * handed over to their own account (see FamilyService.claim).
   */
  async linkPatientToUser(
    linkPatientToUserDto: LinkPatientToUserDto,
    opts: { familyHandover?: boolean } = {},
  ): Promise<PatientEntity> {
    const { patientId, userId } = linkPatientToUserDto;

    // Validate clinic patient exists
    const clinicPatient = await this.getPatientById(patientId);
    const oldClinicIds =
      await this.patientRepository.getClinicIdsForPatient(patientId);

    if (!opts.familyHandover && !clinicPatient.branchId && oldClinicIds.length === 0) {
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
        emergencyContactRelation: mergedData.emergencyContactRelation,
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

      // Re-point visits, appointments, queue tickets, notes, orders,
      // treating-doctor links… so nobody loses this patient after the merge.
      await this.repointPatientReferences(patientId, existingPatient.id);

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

    // Promote plain USER accounts to PATIENT. Never downgrade a doctor /
    // clinic owner / staff account that is also someone's patient.
    const linkedUser = await this.userRepository.findOneById(userId).catch(() => null);
    if (!linkedUser || (linkedUser as any).role === role_type.USER) {
      await this.userRepository.update(userId, {
        role: role_type.PATIENT,
      });
    }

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
      emergencyContactRelation: mergedData.emergencyContactRelation,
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

    await this.repointPatientReferences(clinicPatientId, existingPatient.id);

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
    status: PatientListStatus = 'active',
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
      status,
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
    const branchId = await this.pickBranchId(dto.clinicId, dto.branchId, dto.doctorId);

    const patient = await this.patientRepository.createPatient({
      userId: newUser.id,
      clinicId: dto.clinicId,
      ...({ branchId: branchId || undefined } as Partial<CreatePatientDto>),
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
      const resolvedBranchId = await this.pickBranchId(clinicId, branchId, doctorId);
      if (resolvedBranchId && !patient.branchId) {
        await this.patientRepository.updatePatient(patient.id, { branchId: resolvedBranchId } as any);
      }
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
  /**
   * Move every row that references `fromPatientId` to `toPatientId`.
   *
   * Discovers foreign keys pointing at patient(id) from the catalog so new
   * tables are covered automatically. Each table runs in its own SAVEPOINT so
   * a unique-constraint clash on one table (e.g. the same doctor already
   * linked) never aborts the others. Junction tables with unique keys are
   * handled explicitly: missing rows are copied, duplicates are dropped.
   */
  private async repointPatientReferences(fromPatientId: string, toPatientId: string): Promise<void> {
    if (!this.dataSource || fromPatientId === toPatientId) return;
    const qr = this.dataSource.createQueryRunner();
    await qr.connect();
    await qr.startTransaction();
    try {
      // patient_doctor: copy links the target doesn't have yet, then drop the rest.
      await qr.query(
        `INSERT INTO patient_doctor (id, patient_id, doctor_id, branch_id, relationship, "isActive", "linkedAt")
         SELECT gen_random_uuid(), $2, pd.doctor_id, pd.branch_id, pd.relationship, pd."isActive", pd."linkedAt"
         FROM patient_doctor pd
         WHERE pd.patient_id = $1
           AND NOT EXISTS (
             SELECT 1 FROM patient_doctor x
             WHERE x.patient_id = $2 AND x.doctor_id = pd.doctor_id
               AND x.branch_id IS NOT DISTINCT FROM pd.branch_id
           )`,
        [fromPatientId, toPatientId],
      ).catch((e: any) => this.logger.warn(`repoint patient_doctor: ${e.message}`));
      await qr.query(`DELETE FROM patient_doctor WHERE patient_id = $1`, [fromPatientId]);

      const fks: { table_name: string; column_name: string }[] = await qr.query(
        `SELECT cl.relname AS table_name, att.attname AS column_name
         FROM pg_constraint con
         JOIN pg_class cl ON cl.oid = con.conrelid
         JOIN pg_namespace ns ON ns.oid = cl.relnamespace
         JOIN pg_attribute att ON att.attrelid = con.conrelid AND att.attnum = ANY (con.conkey)
         WHERE con.contype = 'f'
           AND con.confrelid = 'patient'::regclass
           AND ns.nspname = current_schema()
           AND array_length(con.conkey, 1) = 1`,
      );

      let moved = 0;
      for (const fk of fks) {
        if (fk.table_name === 'patient_doctor' || fk.table_name === 'patient_clinic') continue;
        const sp = `sp_${fk.table_name}_${fk.column_name}`.replace(/[^a-zA-Z0-9_]/g, '_').slice(0, 60);
        await qr.query(`SAVEPOINT ${sp}`);
        try {
          const res = await qr.query(
            `UPDATE "${fk.table_name}" SET "${fk.column_name}" = $2 WHERE "${fk.column_name}" = $1`,
            [fromPatientId, toPatientId],
          );
          moved += Array.isArray(res) ? Number(res[1] ?? 0) : 0;
          await qr.query(`RELEASE SAVEPOINT ${sp}`);
        } catch (e: any) {
          await qr.query(`ROLLBACK TO SAVEPOINT ${sp}`);
          this.logger.warn(`repoint ${fk.table_name}.${fk.column_name} skipped: ${e.message}`);
        }
      }
      // Patient columns kept without a foreign key (high-volume / optional tables).
      for (const [table, column] of [
        ['lab_result_value', 'patient_id'],
        ['medication_reminder', 'patient_id'],
      ]) {
        const sp = `sp_extra_${table}`.slice(0, 60);
        await qr.query(`SAVEPOINT ${sp}`);
        try {
          await qr.query(`UPDATE "${table}" SET "${column}" = $2 WHERE "${column}" = $1`, [fromPatientId, toPatientId]);
          await qr.query(`RELEASE SAVEPOINT ${sp}`);
        } catch (e: any) {
          await qr.query(`ROLLBACK TO SAVEPOINT ${sp}`);
          this.logger.warn(`repoint ${table}.${column} skipped: ${e.message}`);
        }
      }
      await qr.commitTransaction();
      this.logger.log(`Re-pointed ${moved} rows from patient ${fromPatientId} to ${toPatientId}`);
    } catch (e: any) {
      await qr.rollbackTransaction().catch(() => undefined);
      this.logger.error(`repointPatientReferences failed (${fromPatientId} -> ${toPatientId}): ${e.message}`);
    } finally {
      await qr.release();
    }
  }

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
      // Phone in any format (0555…, +213 555…, 213555…, spaces/dashes). Names are not
      // searchable globally (patient names are encrypted), so anything else finds nothing.
      const digits = extractAlgerianDigits(trimmed);
      if (!digits) return null;
      const variants = [`213${digits}`, `+213${digits}`, `0${digits}`, digits];
      user = await this.userRepository.findOneByPhoneVariants(variants);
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
  async getDoctorPatients(doctorId: string, status: PatientListStatus = 'active'): Promise<PatientEntity[]> {
    return this.patientRepository.findPatientsByDoctorId(doctorId, status);
  }

  /**
   * The branch a patient is attached to when a facility adds them.
   * 1. the branch picked in the UI, when it belongs to that clinic;
   * 2. the facility id itself when it is a branch;
   * 3. the doctor's primary branch / active association in that clinic;
   * 4. the clinic's main branch (then the oldest active one).
   */
  private async pickBranchId(facilityId?: string, branchId?: string, doctorId?: string): Promise<string | null> {
    if (!facilityId && !branchId) return null;
    const asBranch = facilityId ? await this.clinicBranchRepository.findById(facilityId) : null;
    const clinicId = asBranch ? asBranch.clinicId : facilityId;
    if (branchId) {
      const picked = await this.clinicBranchRepository.findById(branchId);
      if (picked && (!clinicId || picked.clinicId === clinicId)) return picked.id;
    }
    if (asBranch) return asBranch.id;
    if (!clinicId) return null;
    const branches = (await this.clinicBranchRepository.findAllByClinicId(clinicId)).filter((b) => b.isActive !== false);
    if (!branches.length) return clinicId;
    if (doctorId && this.dataSource) {
      try {
        const rows: { id: string }[] = await this.dataSource.query(
          `SELECT primary_branch_id AS id FROM doctor WHERE id = $1 AND primary_branch_id IS NOT NULL
           UNION ALL
           SELECT branch_id AS id FROM doctor_branch_associations WHERE doctor_id = $1 AND "isActive" = true`,
          [doctorId],
        );
        const ids = new Set(branches.map((b) => b.id));
        const mine = rows.find((r) => ids.has(r.id));
        if (mine) return mine.id;
      } catch (e) {
        this.logger.warn(`pickBranchId doctor lookup failed: ${(e as Error).message}`);
      }
    }
    return branches[0].id;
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
   * Helper: Resolves a Branch ID or Clinic ID to a Clinic ID.
   */
  private async resolveToClinicId(id: string): Promise<string> {
    if (!id) return id;
    try {
      const branch = await this.clinicBranchRepository.findById(id);
      if (branch?.clinicId) return branch.clinicId;
    } catch {}
    return id;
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

  /**
   * Get complete cross-facility longitudinal medical history for a patient.
   * Pulls visits, prescriptions, notes, orders, documents, letters, admissions
   * across the whole system. Ordered last to first (newest to oldest).
   */
  async getPatientHistory(
    patientId: string,
    currentUser: any,
    options: {
      types?: string;
      page?: number;
      limit?: number;
      sort?: 'ASC' | 'DESC';
      source?: 'all' | 'clinic' | 'external';
      searchTerm?: string;
    } = {},
  ) {
    if (!this.dataSource) {
      throw new BadRequestException('Database connection is unavailable');
    }

    const patient = await this.getPatientById(patientId);
    const patientUserId = patient.userId;
    const currentUserId = currentUser?.sub;
    const requestedSort = options.sort || 'DESC';
    const page = Math.max(1, options.page || 1);
    const limit = Math.max(1, Math.min(100, options.limit || 50));
    const allowedTypes = options.types
      ? options.types.toLowerCase().split(',').map((t) => t.trim())
      : null;

    // 1. Resolve user's affiliated clinic IDs to accurately distinguish own-clinic vs external
    const userClinicIds = new Set<string>();
    if (currentUser?.activeFacilityId) {
      userClinicIds.add(currentUser.activeFacilityId);
      const res = await this.resolveToClinicId(currentUser.activeFacilityId);
      if (res) userClinicIds.add(res);
    }
    if (currentUserId) {
      try {
        const staffClinics = await this.dataSource.query(
          `SELECT clinic_id FROM clinic_staff WHERE user_id = $1 AND status = 'ACTIVE'
           UNION
           SELECT cb.clinic_id FROM doctor_branch_associations dba
           JOIN clinic_branch cb ON cb.id = dba.branch_id
           JOIN doctor d ON d.id = dba.doctor_id
           WHERE d.user_id = $1 AND dba."isActive" = true
           UNION
           SELECT id AS clinic_id FROM clinic WHERE owner_id IN (SELECT id FROM clinic_owner WHERE user_id = $1)`,
          [currentUserId],
        );
        staffClinics.forEach((row: any) => {
          if (row.clinic_id) userClinicIds.add(row.clinic_id);
        });
      } catch (e: any) {
        this.logger.warn(`Could not resolve user clinic affiliations: ${e.message}`);
      }
    }

    // 2. Fetch permissions & emergency access grants for document access control
    const permittedDocIds = new Set<string>();
    if (currentUserId && this.dataSource) {
      try {
        const activePermissions = await this.dataSource.getRepository(DocumentPermissionEntity).find({
          where: { granteeId: currentUserId, isActive: true },
          select: ['documentId', 'expiresAt'],
        });
        const now = new Date();
        activePermissions.forEach((p) => {
          if (!p.expiresAt || p.expiresAt > now) {
            if (p.documentId) permittedDocIds.add(p.documentId);
          }
        });

        const emergencyAccesses = await this.dataSource.getRepository(EmergencyAccessEntity).find({
          where: { accessedBy: currentUserId },
          select: ['documentId', 'documentsAccessed', 'accessedAt', 'durationMinutes'],
        });
        emergencyAccesses.forEach((ea) => {
          const accessedTime = ea.accessedAt ? new Date(ea.accessedAt).getTime() : 0;
          const expiryTime = accessedTime + (ea.durationMinutes || 60) * 60 * 1000;
          if (expiryTime > now.getTime()) {
            if (ea.documentId) permittedDocIds.add(ea.documentId);
            if (Array.isArray(ea.documentsAccessed)) {
              ea.documentsAccessed.forEach((id: string) => permittedDocIds.add(id));
            }
          }
        });
      } catch (e: any) {
        this.logger.warn(`Could not check permissions/emergency access: ${e.message}`);
      }
    }

    // Same rule as the /view guard: a care relation (treating doctor or a
    // visit) unlocks PUBLIC/PRIVATE documents that have no branch.
    let careRelation = false;
    if (currentUserId && this.dataSource) {
      careRelation = await hasCareRelation(this.dataSource.manager, currentUserId, {
        patientId,
        patientUserId: patientUserId ?? null,
      }).catch(() => false);
    }

    const items: any[] = [];

    const formatDate = (d: Date | string | null | undefined): string => {
      if (!d) return '';
      const dt = typeof d === 'string' ? new Date(d) : d;
      return dt.toISOString();
    };

    // 3. Query records in parallel across all medical domains
    const [visits, prescriptions, notes, orders, documents, letters, admissions] = await Promise.all([
      // Visits
      (!allowedTypes || allowedTypes.includes('visits') || allowedTypes.includes('visit'))
        ? this.dataSource.getRepository(VisitEntity).find({
            where: { patientId },
            relations: ['doctor', 'doctor.user', 'clinic', 'branch', 'branch.clinic'],
            order: { visitDate: 'DESC' },
          }).catch((err) => {
            this.logger.warn(`Error loading visits: ${err.message}`);
            return [];
          })
        : [],

      // Prescriptions
      (!allowedTypes || allowedTypes.includes('prescriptions') || allowedTypes.includes('prescription'))
        ? this.dataSource.getRepository(PrescriptionEntity).find({
            where: patientUserId ? [{ patientId }, { userId: patientUserId }] : [{ patientId }],
            relations: ['doctor', 'doctor.user', 'clinic', 'branch', 'branch.clinic', 'items'],
            order: { prescriptionDate: 'DESC' },
          }).catch((err) => {
            this.logger.warn(`Error loading prescriptions: ${err.message}`);
            return [];
          })
        : [],

      // Notes
      (!allowedTypes || allowedTypes.includes('notes') || allowedTypes.includes('note'))
        ? this.dataSource.getRepository(NoteEntity).find({
            where: { patientId },
            relations: ['doctor', 'doctor.user', 'user', 'branch', 'branch.clinic'],
            order: { createdAt: 'DESC' },
          }).catch((err) => {
            this.logger.warn(`Error loading notes: ${err.message}`);
            return [];
          })
        : [],

      // Ancillary Orders
      (!allowedTypes || allowedTypes.includes('orders') || allowedTypes.includes('order'))
        ? this.dataSource.getRepository(AncillaryOrderEntity).find({
            where: { patientId },
            relations: ['requester'],
            order: { createdAt: 'DESC' },
          }).catch((err) => {
            this.logger.warn(`Error loading orders: ${err.message}`);
            return [];
          })
        : [],

      // Documents
      (!allowedTypes || allowedTypes.includes('documents') || allowedTypes.includes('document'))
        ? this.dataSource.getRepository(MedicalDocumentEntity).find({
            where: patientUserId
              ? [{ patientId, isArchived: false }, { userId: patientUserId, isArchived: false }]
              : [{ patientId, isArchived: false }],
            relations: ['uploader', 'branch', 'branch.clinic'],
            order: { documentDate: 'DESC' },
          }).catch((err) => {
            this.logger.warn(`Error loading documents: ${err.message}`);
            return [];
          })
        : [],

      // Visit Letters
      (!allowedTypes || allowedTypes.includes('letters') || allowedTypes.includes('letter'))
        ? this.dataSource.getRepository(VisitLetterEntity).find({
            where: { patientId },
            relations: ['doctor', 'doctor.user', 'visit'],
            order: { createdAt: 'DESC' },
          }).catch((err) => {
            this.logger.warn(`Error loading letters: ${err.message}`);
            return [];
          })
        : [],

      // Inpatient Admissions (no clinic/branch relation in entity, resolved via clinicId)
      (!allowedTypes || allowedTypes.includes('admissions') || allowedTypes.includes('admission'))
        ? this.dataSource.getRepository(InpatientAdmissionEntity).find({
            where: { patientId },
            order: { admissionDate: 'DESC' },
          }).catch((err) => {
            this.logger.warn(`Error loading admissions: ${err.message}`);
            return [];
          })
        : [],
    ]);

    // 4. Batch load Order details and results so doctors can see them
    const orderIds = orders.map((o) => o.id).filter(Boolean);
    const radDetailsMap = new Map<string, RadiologyOrderDetailEntity>();
    const labDetailsMap = new Map<string, LabOrderDetailEntity>();
    const radResultsMap = new Map<string, RadiologyResultEntity>();
    const labResultsMap = new Map<string, LabResultEntity>();
    const docRequestsMap = new Map<string, PatientDocumentRequestEntity>();

    if (orderIds.length > 0 && this.dataSource) {
      try {
        const [radDetails, labDetails, radResults, labResults, docRequests] = await Promise.all([
          this.dataSource.getRepository(RadiologyOrderDetailEntity).find({ where: { orderId: In(orderIds) } }).catch(() => []),
          this.dataSource.getRepository(LabOrderDetailEntity).find({ where: { orderId: In(orderIds) } }).catch(() => []),
          this.dataSource.getRepository(RadiologyResultEntity).find({ where: { orderId: In(orderIds) }, relations: ['radiologist'] }).catch(() => []),
          this.dataSource.getRepository(LabResultEntity).find({ where: { orderId: In(orderIds) }, relations: ['performedBy'] }).catch(() => []),
          this.dataSource.getRepository(PatientDocumentRequestEntity).find({ where: { orderId: In(orderIds) } }).catch(() => []),
        ]);
        radDetails.forEach((d) => radDetailsMap.set(d.orderId, d));
        labDetails.forEach((d) => labDetailsMap.set(d.orderId, d));
        radResults.forEach((r) => radResultsMap.set(r.orderId, r));
        labResults.forEach((r) => labResultsMap.set(r.orderId, r));
        docRequests.forEach((dr) => docRequestsMap.set(dr.orderId, dr));
      } catch (e: any) {
        this.logger.warn(`Error loading order details/results: ${e.message}`);
      }
    }

    // 5. Batch resolve clinic names across all entities
    const referencedClinicIds = new Set<string>();
    visits.forEach((v) => { if (v.clinicId) referencedClinicIds.add(v.clinicId); });
    prescriptions.forEach((p) => { if (p.clinicId) referencedClinicIds.add(p.clinicId); });
    admissions.forEach((a) => { if (a.clinicId) referencedClinicIds.add(a.clinicId); });
    orders.forEach((o) => {
      if (o.clinicId) referencedClinicIds.add(o.clinicId);
      if (o.destinationClinicId) referencedClinicIds.add(o.destinationClinicId);
      if (o.orderingClinicId) referencedClinicIds.add(o.orderingClinicId);
    });
    documents.forEach((d) => {
      if (d.branch?.clinicId) referencedClinicIds.add(d.branch.clinicId);
    });

    const clinicMap = new Map<string, string>();
    if (referencedClinicIds.size > 0 && this.dataSource) {
      try {
        const clinics = await this.dataSource.getRepository(ClinicEntity).find({
          where: { id: In(Array.from(referencedClinicIds)) },
          select: ['id', 'name'],
        });
        clinics.forEach((c) => {
          if (c.name) clinicMap.set(c.id, c.name);
        });
      } catch (e: any) {
        this.logger.warn(`Could not load clinic names: ${e.message}`);
      }
    }

    const cleanHtml = (raw: string | null | undefined): string => {
      if (!raw) return '';
      return raw
        .replace(/<[^>]*>/g, ' ')
        .replace(/&nbsp;/g, ' ')
        .replace(/&amp;/g, '&')
        .replace(/&lt;/g, '<')
        .replace(/&gt;/g, '>')
        .replace(/\s+/g, ' ')
        .trim();
    };

    // Map Visits (Only External)
    visits.forEach((visit) => {
      const isOwn = visit.clinicId ? userClinicIds.has(visit.clinicId) : false;
      if (isOwn) return; // Only external facilities

      const d = visit.visitDate || (visit as any).createdAt;
      const doctorName = visit.doctor?.user
        ? `Dr. ${visit.doctor.user.firstName || ''} ${visit.doctor.user.lastName || ''}`.trim()
        : 'Médecin traitant';
      const clinicName = visit.clinic?.name || visit.branch?.clinic?.name || (visit.clinicId ? clinicMap.get(visit.clinicId) : null) || 'Clinique externe';
      const cleanComplaint = cleanHtml(visit.chiefComplaint);
      const cleanNotes = cleanHtml(visit.notes);

      items.push({
        id: visit.id,
        type: 'VISIT',
        date: formatDate(d),
        timestamp: d ? new Date(d).getTime() : 0,
        title: cleanComplaint || `Consultation (${visit.visitType || 'Standard'})`,
        summary: cleanNotes
          ? (cleanNotes.length > 180 ? cleanNotes.slice(0, 180) + '...' : cleanNotes)
          : (cleanComplaint || 'Consultation médicale'),
        category: visit.visitType,
        status: visit.status,
        visibility: 'OPEN',
        authorName: doctorName,
        authorSpecialty: visit.doctor?.specialization,
        clinicName,
        clinicId: visit.clinicId,
        branchId: visit.branchId,
        isOwnClinic: false,
        payload: {
          chiefComplaint: cleanComplaint,
          notes: cleanNotes,
          rawNotes: visit.notes,
          diagnosis: visit.diagnosis || [],
          structuredDiagnosis: visit.structuredDiagnosis || [],
          chronicConditions: visit.chronicConditions || [],
          vitals: visit.vitals || null,
          medications: visit.medications || [],
          procedures: visit.procedures || [],
          followUpDate: visit.followUpDate,
          durationMinutes: visit.durationMinutes,
          status: visit.status,
          attachmentUrls: visit.attachmentUrls || [],
        },
      });
    });

    // Map Prescriptions (Only External, active/finalized, no revoked)
    prescriptions.forEach((rx) => {
      const isOwn = rx.clinicId ? userClinicIds.has(rx.clinicId) : false;
      if (isOwn) return; // Only external facilities
      if (['REVOKED', 'CANCELLED'].includes(rx.status)) return; // Exclude revoked/cancelled

      const d = rx.prescriptionDate || rx.createdAt;
      const doctorName = rx.doctor?.user
        ? `Dr. ${rx.doctor.user.firstName || ''} ${rx.doctor.user.lastName || ''}`.trim()
        : 'Médecin prescripteur';
      const clinicName = rx.clinic?.name || rx.branch?.name || (rx.clinicId ? clinicMap.get(rx.clinicId) : null) || 'Cabinet médical externe';
      const itemsList = rx.items || [];
      const medSummary = itemsList.length > 0
        ? itemsList.map((i: any) => i.medicationName).filter(Boolean).slice(0, 3).join(', ') +
          (itemsList.length > 3 ? ` (+${itemsList.length - 3} autres)` : '')
        : (cleanHtml(rx.diagnosis) || `${itemsList.length} médicament(s)`);

      items.push({
        id: rx.id,
        type: 'PRESCRIPTION',
        date: formatDate(d),
        timestamp: d ? new Date(d).getTime() : 0,
        title: `Ordonnance #${rx.prescriptionNumber || rx.id.slice(0, 8)}`,
        summary: medSummary,
        category: rx.prescriptionType,
        status: rx.status,
        visibility: 'OPEN',
        authorName: doctorName,
        authorSpecialty: rx.doctor?.specialization,
        clinicName,
        clinicId: rx.clinicId,
        branchId: rx.branchId,
        isOwnClinic: false,
        payload: {
          prescriptionNumber: rx.prescriptionNumber,
          prescriptionDate: rx.prescriptionDate,
          expiryDate: rx.expiryDate,
          status: rx.status,
          prescriptionType: rx.prescriptionType,
          diagnosis: cleanHtml(rx.diagnosis),
          notes: cleanHtml(rx.notes),
          allergies: rx.allergies,
          itemsCount: itemsList.length,
          items: itemsList.map((i: any) => ({
            id: i.id,
            medicationName: i.medicationName,
            dosageForm: i.dosageForm || i.medicationForm,
            dosage: i.dosage,
            frequency: i.frequency,
            duration: i.duration,
            instructions: i.instructions,
            quantity: i.quantity,
          })),
        },
      });
    });

    // Map Notes (Only External, finalized only, no drafts, strip HTML from summary)
    notes.forEach((note) => {
      const isOwn = note.branch?.clinicId ? userClinicIds.has(note.branch.clinicId) : false;
      if (isOwn) return; // Only external facilities
      if (note.status === document_status.DRAFT) return; // Exclude drafts

      const d = note.createdAt;
      const authorName = note.doctor?.user
        ? `Dr. ${note.doctor.user.firstName || ''} ${note.doctor.user.lastName || ''}`.trim()
        : (note.user ? `${note.user.firstName || ''} ${note.user.lastName || ''}`.trim() : 'Praticien tiers');
      const clinicName = note.branch?.clinic?.name || (note.branch?.clinicId ? clinicMap.get(note.branch.clinicId) : null) || (note.branchId ? 'Cabinet médical externe' : 'Pratique médicale libérale');
      const cleanSummary = cleanHtml(note.summary || note.content);
      const cleanContent = cleanHtml(note.content);

      items.push({
        id: note.id,
        type: 'NOTE',
        date: formatDate(d),
        timestamp: d ? new Date(d).getTime() : 0,
        title: note.title || `Note clinique (${note.noteType || 'Consultation'})`,
        summary: cleanSummary ? (cleanSummary.length > 180 ? cleanSummary.slice(0, 180) + '...' : cleanSummary) : 'Observation clinique',
        category: note.noteType,
        status: note.status,
        visibility: 'OPEN',
        authorName,
        authorSpecialty: note.doctor?.specialization,
        clinicName,
        branchId: note.branchId,
        isOwnClinic: false,
        payload: {
          title: note.title,
          content: cleanContent,
          rawContent: note.content,
          noteType: note.noteType,
          summary: cleanSummary,
          followUpInstructions: cleanHtml(note.followUpInstructions),
          diagnosisCodes: note.diagnosisCodes || [],
          nextAppointmentDate: note.nextAppointmentDate,
          status: note.status,
        },
      });
    });

    // Map Ancillary Orders (Only External, ONLY with results)
    orders.forEach((ord) => {
      const isOwn = ord.clinicId ? userClinicIds.has(ord.clinicId) : false;
      if (isOwn) return; // Only external facilities

      const radResult = radResultsMap.get(ord.id);
      const labResult = labResultsMap.get(ord.id);
      const radDetail = radDetailsMap.get(ord.id);
      const labDetail = labDetailsMap.get(ord.id);

      const docRequest = docRequestsMap.get(ord.id);

      const hasResults =
        ['RESULT_READY', 'COMPLETED'].includes(ord.status) ||
        Boolean(radResult && (radResult.findings || radResult.impression || radResult.reportPdfUrl)) ||
        Boolean(labResult && ((labResult.resultsData && labResult.resultsData.length > 0) || labResult.notes || labResult.pdfUrl)) ||
        Boolean(docRequest?.uploadedFileUrl);

      if (!hasResults) return; // Exclude orders without results!

      const d = ord.scheduledFor || ord.createdAt;
      const requesterName = ord.requester
        ? `${ord.requester.firstName || ''} ${ord.requester.lastName || ''}`.trim()
        : 'Médecin demandeur';

      const clinicName =
        ord.externalDestinationName ||
        ord.externalReferringClinicName ||
        (ord.destinationClinicId ? clinicMap.get(ord.destinationClinicId) : null) ||
        (ord.clinicId ? clinicMap.get(ord.clinicId) : null) ||
        (ord.type === 'LAB' ? 'Laboratoire d\'analyses médicales' : 'Centre d\'imagerie médicale');

      items.push({
        id: ord.id,
        type: 'ORDER',
        date: formatDate(d),
        timestamp: d ? new Date(d).getTime() : 0,
        title: radDetail?.bodyRegion
          ? `${radDetail.modality || ord.type} - ${radDetail.bodyRegion}`
          : (labDetail?.requestedTests?.length
              ? labDetail.requestedTests.map((t: any) => t.testName || t.name || t).filter(Boolean).slice(0, 2).join(', ')
              : `Résultat ${ord.type} (${ord.accessionNumber || ord.id.slice(0, 8)})`),
        summary: cleanHtml(ord.clinicalIndication) || (radResult?.impression ? cleanHtml(radResult.impression) : `Résultats d'examen ${ord.type} disponibles`),
        category: ord.type,
        status: ord.status,
        visibility: 'OPEN',
        authorName: requesterName,
        clinicName,
        clinicId: ord.clinicId,
        branchId: ord.branchId,
        isOwnClinic: false,
        payload: {
          accessionNumber: ord.accessionNumber,
          type: ord.type,
          status: ord.status,
          priority: ord.priority,
          clinicalIndication: cleanHtml(ord.clinicalIndication),
          specialInstructions: cleanHtml(ord.specialInstructions),
          destinationMode: ord.destinationMode,
          isStat: ord.isStat,
          radiologyDetail: radDetail ? {
            modality: radDetail.modality,
            bodyRegion: radDetail.bodyRegion,
            laterality: radDetail.laterality,
            contrastRequired: radDetail.contrastRequired,
            contrastAgent: radDetail.contrastAgent,
          } : null,
          labDetail: labDetail ? {
            requestedTests: labDetail.requestedTests || [],
            specimenType: labDetail.specimenType,
            collectionMethod: labDetail.collectionMethod,
            fastingRequired: labDetail.fastingRequired,
          } : null,
          radiologyResult: radResult ? {
            findings: cleanHtml(radResult.findings),
            impression: cleanHtml(radResult.impression),
            recommendations: cleanHtml(radResult.recommendations),
            reportPdfUrl: radResult.reportPdfUrl,
            resultDocumentId: radResult.resultDocumentId ?? null,
            reportStatus: radResult.reportStatus,
            isCritical: radResult.isCritical,
            criticalFindingNote: radResult.criticalFindingNote,
            radiologistName: radResult.radiologist ? `Dr. ${radResult.radiologist.firstName || ''} ${radResult.radiologist.lastName || ''}`.trim() : null,
            finalizedAt: radResult.finalizedAt,
          } : null,
          labResult: labResult ? {
            resultsData: labResult.resultsData || [],
            pdfUrl: labResult.pdfUrl,
            notes: cleanHtml(labResult.notes),
            hasCriticalValues: labResult.hasCriticalValues,
            performedByName: labResult.performedBy ? `${labResult.performedBy.firstName || ''} ${labResult.performedBy.lastName || ''}`.trim() : null,
            interpretedAt: labResult.interpretedAt,
          } : null,
          // PATIENT_DOCUMENT_REQUEST result: the uploaded file URL
          documentRequestUrl: docRequest?.uploadedFileUrl || null,
          // New uploads store the medical document id; older rows a URL/key.
          documentRequestDocumentId:
            docRequest?.uploadedFileUrl && /^[0-9a-f-]{36}$/i.test(docRequest.uploadedFileUrl)
              ? docRequest.uploadedFileUrl
              : null,
          documentRequestTitle: docRequest?.requestTitle || null,
          documentRequestUploadedAt: docRequest?.uploadedAt || null,
        },
      });
    });

    // Map Documents (Only External, with server-enforced access control)
    documents.forEach((doc) => {
      const isOwn = doc.branch?.clinicId ? userClinicIds.has(doc.branch.clinicId) : false;
      if (isOwn) return; // Only external facilities

      const d = doc.documentDate || doc.createdAt;

      let authorName = 'Non spécifié';
      if (doc.uploader) {
        const fullName = `${doc.uploader.firstName || ''} ${doc.uploader.lastName || ''}`.trim();
        if (doc.uploaderType === 'DOCTOR' || doc.uploader.role === 'DOCTOR') {
          authorName = `Dr. ${fullName}`;
        } else if (doc.uploaderType === 'PATIENT' || doc.userId === doc.uploaderId || doc.uploader.role === 'PATIENT') {
          authorName = fullName ? `${fullName} (Patient)` : 'Patient';
        } else {
          authorName = fullName;
        }
      } else if (doc.uploaderType === 'PATIENT' || doc.userId === doc.uploaderId) {
        authorName = 'Patient (Import direct)';
      }

      let clinicName = doc.branch?.clinic?.name;
      if (!clinicName && doc.branch?.clinicId) {
        clinicName = clinicMap.get(doc.branch.clinicId);
      }
      if (!clinicName) {
        if (doc.uploaderType === 'PATIENT' || doc.userId === doc.uploaderId || doc.uploader?.role === 'PATIENT') {
          clinicName = 'Dossier Personnel du Patient';
        } else if (doc.uploaderType === 'DOCTOR' || doc.uploader?.role === 'DOCTOR') {
          clinicName = doc.uploader ? `Cabinet Dr. ${doc.uploader.lastName || doc.uploader.firstName}` : 'Cabinet Médical';
        } else if (doc.uploaderType === 'LAB') {
          clinicName = 'Laboratoire d\'analyses médicales';
        } else if (doc.uploaderType === 'CLINIC') {
          clinicName = 'Clinique externe';
        } else {
          clinicName = 'Dossier Médical Externe';
        }
      }

      const isOwner = (doc.uploaderId && doc.uploaderId === currentUserId) || (doc.userId && doc.userId === currentUserId);
      const isPermitted = permittedDocIds.has(doc.id);
      const isPublic = doc.securityLevel === 'PUBLIC';

      const relationOpen = !doc.branchId && careRelation && RELATION_VISIBLE_LEVELS.includes(levelOf(doc));

      // LOCKED ⇔ the /view guard would refuse (see document_permission/access-rules.ts)
      const isLocked = !isPublic && !isOwner && !isPermitted && !relationOpen;

      if (isLocked) {
        // LOCKED STUB — Zero sensitive data/URLs, but clear metadata for clinical awareness
        items.push({
          id: doc.id,
          type: 'DOCUMENT',
          date: formatDate(d),
          timestamp: d ? new Date(d).getTime() : 0,
          title: doc.title || 'Document médical externe protégé',
          // No description on locked stubs: it can contain clinical details.
          summary: '',
          category: doc.documentType,
          status: 'LOCKED',
          visibility: 'LOCKED',
          isConfidential: true,
          authorName,
          clinicName,
          clinicId: doc.branch?.clinicId,
          branchId: doc.branchId,
          isOwnClinic: false,
          payload: {
            documentId: doc.id,
            documentType: doc.documentType,
            securityLevel: doc.securityLevel,
            fileExtension: doc.fileExtension,
            fileSize: doc.fileSize,
            tags: doc.tags || [],
            isLocked: true,
          },
        });
      } else {
        // OPEN document
        items.push({
          id: doc.id,
          type: 'DOCUMENT',
          date: formatDate(d),
          timestamp: d ? new Date(d).getTime() : 0,
          title: doc.title || `Document ${doc.documentType}`,
          summary: cleanHtml(doc.description) || `${doc.documentType} (${doc.fileExtension?.toUpperCase() || 'Fichier'})`,
          category: doc.documentType,
          status: 'OPEN',
          visibility: 'OPEN',
          isConfidential: doc.securityLevel !== 'PUBLIC',
          authorName,
          clinicName,
          clinicId: doc.branch?.clinicId,
          branchId: doc.branchId,
          isOwnClinic: false,
          payload: {
            documentId: doc.id,
            documentType: doc.documentType,
            fileSize: doc.fileSize,
            fileExtension: doc.fileExtension,
            securityLevel: doc.securityLevel,
            isVerified: doc.isVerified,
            description: cleanHtml(doc.description),
            tags: doc.tags || [],
            isLocked: false,
          },
        });
      }
    });

    // Map Visit Letters (Only External)
    letters.forEach((ltr) => {
      const isOwn = ltr.clinicId ? userClinicIds.has(ltr.clinicId) : false;
      if (isOwn) return; // Only external facilities

      const d = ltr.createdAt;
      const authorName = ltr.doctor?.user
        ? `Dr. ${ltr.doctor.user.firstName || ''} ${ltr.doctor.user.lastName || ''}`.trim()
        : 'Médecin traitant';
      const clinicName = ltr.visit?.clinic?.name || (ltr.clinicId ? clinicMap.get(ltr.clinicId) : null) || 'Établissement médical externe';
      const cleanBody = cleanHtml(ltr.body);

      items.push({
        id: ltr.id,
        type: 'LETTER',
        date: formatDate(d),
        timestamp: d ? new Date(d).getTime() : 0,
        title: ltr.title || `Courrier médical (${ltr.category || 'Général'})`,
        summary: cleanBody ? (cleanBody.length > 180 ? cleanBody.slice(0, 180) + '...' : cleanBody) : 'Courrier médical émis',
        category: ltr.category,
        status: 'ISSUED',
        visibility: 'OPEN',
        authorName,
        clinicName,
        clinicId: ltr.clinicId,
        isOwnClinic: false,
        payload: {
          category: ltr.category,
          title: ltr.title,
          body: cleanBody,
          rawBody: ltr.body,
          variables: ltr.variables || {},
        },
      });
    });

    // Map Inpatient Admissions (Only External)
    admissions.forEach((adm) => {
      const isOwn = adm.clinicId ? userClinicIds.has(adm.clinicId) : false;
      if (isOwn) return; // Only external facilities

      const d = adm.admissionDate;
      const clinicName = (adm.clinicId ? clinicMap.get(adm.clinicId) : null) || 'Établissement Hospitalier externe';

      items.push({
        id: adm.id,
        type: 'ADMISSION',
        date: formatDate(d),
        timestamp: d ? new Date(d).getTime() : 0,
        title: `Hospitalisation ${adm.roomNumber ? `(Chambre ${adm.roomNumber})` : ''}`,
        summary: cleanHtml(adm.treatmentPlan) || `Séjour hospitalier (${adm.status})`,
        category: 'HOSPITALISATION',
        status: adm.status,
        visibility: 'OPEN',
        authorName: 'Équipe hospitalière externe',
        clinicName,
        clinicId: adm.clinicId,
        branchId: adm.branchId,
        isOwnClinic: false,
        payload: {
          roomNumber: adm.roomNumber,
          bedNumber: adm.bedNumber,
          admissionDate: adm.admissionDate,
          dischargeDate: adm.dischargeDate,
          treatmentPlan: cleanHtml(adm.treatmentPlan),
          status: adm.status,
        },
      });
    });

    // Sort: Default DESC (last to first / newest first)
    items.sort((a, b) => {
      if (requestedSort === 'ASC') {
        return a.timestamp - b.timestamp;
      }
      return b.timestamp - a.timestamp;
    });

    // Clinical Summary at a glance (computed before filtering so doctor always sees full picture)
    const latestVisit = visits[0];
    const latestVisitWithVitals = visits.find((v) => v.vitals && Object.keys(v.vitals).length > 0);
    const activeMeds = new Map<string, any>();
    prescriptions
      .filter((rx) => rx.status === 'ACTIVE')
      .forEach((rx) => {
        (rx.items || []).forEach((item: any) => {
          if (item.medicationName && !activeMeds.has(item.medicationName.toLowerCase())) {
            activeMeds.set(item.medicationName.toLowerCase(), {
              name: item.medicationName,
              dosage: item.dosage,
              form: item.dosageForm || item.medicationForm,
              prescribedAt: rx.prescriptionDate || rx.createdAt,
              doctor: rx.doctor?.user ? `Dr. ${rx.doctor.user.lastName || ''}`.trim() : '',
            });
          }
        });
      });

    const summary = {
      bloodType: patient.bloodType,
      allergies: patient.allergies || [],
      chronicConditions: patient.chronicConditions || [],
      totalEncounters: items.length,
      counts: {
        all: items.length,
        visits: visits.length,
        prescriptions: prescriptions.length,
        notes: notes.length,
        orders: orders.length,
        documents: documents.length,
        letters: letters.length,
        admissions: admissions.length,
        external: items.filter((i) => !i.isOwnClinic).length,
        ownClinic: items.filter((i) => i.isOwnClinic).length,
      },
      lastVisit: latestVisit
        ? {
            date: latestVisit.visitDate || (latestVisit as any).createdAt,
            doctorName: latestVisit.doctor?.user
              ? `Dr. ${latestVisit.doctor.user.firstName || ''} ${latestVisit.doctor.user.lastName || ''}`.trim()
              : null,
            clinicName: latestVisit.clinic?.name || latestVisit.branch?.name || null,
            chiefComplaint: latestVisit.chiefComplaint || null,
          }
        : null,
      recentVitals: latestVisitWithVitals?.vitals || null,
      activeMedications: Array.from(activeMeds.values()),
      clinicsInvolved: Array.from(new Set(items.map((i) => i.clinicName).filter(Boolean))),
    };

    // Filter by source: 'all' | 'clinic' | 'external'
    let filtered = items;
    if (options.source === 'clinic') {
      filtered = filtered.filter((i) => i.isOwnClinic);
    } else if (options.source === 'external') {
      filtered = filtered.filter((i) => !i.isOwnClinic);
    }

    // Filter by searchTerm if provided
    if (options.searchTerm?.trim()) {
      const q = options.searchTerm.trim().toLowerCase();
      filtered = filtered.filter(
        (i) =>
          i.title?.toLowerCase().includes(q) ||
          i.summary?.toLowerCase().includes(q) ||
          i.authorName?.toLowerCase().includes(q) ||
          i.clinicName?.toLowerCase().includes(q) ||
          i.category?.toLowerCase().includes(q) ||
          (i.payload?.diagnosis && JSON.stringify(i.payload.diagnosis).toLowerCase().includes(q)),
      );
    }

    // Paginate
    const total = filtered.length;
    const startIndex = (page - 1) * limit;
    const paginated = filtered.slice(startIndex, startIndex + limit);

    // Audit log
    if (currentUserId) {
      try {
        this.dataSource.query(
          `INSERT INTO permission_audit_log (id, action, changed_by, "changedAt", "newValues")
           VALUES (gen_random_uuid(), 'EHR_HISTORY_VIEW', $1, NOW(), $2)`,
          [
            currentUserId,
            JSON.stringify({
              patientId,
              itemsCount: paginated.length,
              total,
              source: options.source || 'all',
            }),
          ],
        ).catch(() => {});
      } catch {}
    }

    return {
      data: paginated,
      total,
      page,
      limit,
      totalPages: Math.ceil(total / limit) || 1,
      summary,
    };
  }
}

