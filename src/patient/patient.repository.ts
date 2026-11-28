import { Repository } from 'typeorm';
import { PatientEntity } from './entity/patient.entity';
import { PatientClinicEntity } from './entity/patient-clinic.entity';
import { PatientDoctorEntity } from './entity/patient-doctor.entity';
import { InjectRepository } from '@nestjs/typeorm';
import { Injectable, Logger, Optional } from '@nestjs/common';
import { EventEmitter2 } from '@nestjs/event-emitter';
import { CreatePatientDto } from './dto/create-patient.dto';
import { UpdatePatientDto } from './dto/update-patient.dto';
import { CreateClinicPatientDto } from './dto/create-clinic-patient.dto';
import { VisitEntity } from 'src/visit/entity/visit.entity';
import { NoteEntity } from 'src/note/entity/note.entity';

export type PatientListStatus = 'active' | 'archived' | 'all';

function archivedClause(status: PatientListStatus): string {
  if (status === 'archived') return 'patient.isArchived = true';
  if (status === 'all') return '1 = 1';
  return 'patient.isArchived = false';
}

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
    @InjectRepository(VisitEntity)
    private readonly visitRepository: Repository<VisitEntity>,
    @InjectRepository(NoteEntity)
    private readonly noteRepository: Repository<NoteEntity>,
    @Optional()
    private readonly events?: EventEmitter2,
  ) {}

  /**
   * Create a new patient record (linked to user)
   */
  async createPatient(
    createPatientDto: CreatePatientDto,
  ): Promise<PatientEntity> {
    const patient = this.patientRepository.create(createPatientDto);
    const saved = await this.patientRepository.save(patient);
    this.healthListsChanged(saved.id, createPatientDto as any, false);
    return saved;
  }

  /**
   * Allergies / chronic conditions written through the patient form: the booklet
   * (patient_condition, the reference list) follows. replace = the form holds the whole list.
   */
  private healthListsChanged(patientId: string, dto: { allergies?: string[] | null; chronicConditions?: string[] | null }, replace: boolean) {
    if (!this.events || !patientId) return;
    if (!Array.isArray(dto?.allergies) && !Array.isArray(dto?.chronicConditions)) return;
    this.events.emit('patient.health-lists.changed', {
      patientId,
      allergies: Array.isArray(dto.allergies) ? dto.allergies : undefined,
      chronicConditions: Array.isArray(dto.chronicConditions) ? dto.chronicConditions : undefined,
      replace,
    });
  }

  /**
   * Create a clinic-specific patient record (not linked to user initially)
   */
  async createClinicPatient(
    createClinicPatientDto: CreateClinicPatientDto,
  ): Promise<PatientEntity> {
    const patient = this.patientRepository.create(createClinicPatientDto);
    const saved = await this.patientRepository.save(patient);
    this.healthListsChanged(saved.id, createClinicPatientDto as any, false);
    return saved;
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
      relations: ['user', 'branch', 'branch.clinic'],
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
    status: PatientListStatus = 'active',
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
      .where(archivedClause(status))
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
  async findPatientsByDoctorId(doctorId: string, status: PatientListStatus = 'active'): Promise<PatientEntity[]> {
    return this.patientRepository
      .createQueryBuilder('patient')
      .leftJoinAndSelect('patient.user', 'user')
      .leftJoinAndSelect('patient.branch', 'branch')
      .leftJoinAndSelect('patient.patientDoctors', 'patientDoctors')
      .leftJoinAndSelect('patient.patientClinics', 'patientClinics')
      .leftJoinAndSelect('patientClinics.branch', 'pcBranch')
      .where(archivedClause(status))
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
    this.healthListsChanged(patientId, updatePatientDto as any, true);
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
    status: PatientListStatus = 'active',
  ): Promise<PatientEntity[]> {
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
      .where(archivedClause(status))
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
    const patientIds = allPatients.map((p) => p.id);

    // 2. Batch-fetch visits for all these patients (one query, no N+1)
    const visits = patientIds.length
      ? await this.visitRepository
          .createQueryBuilder('v')
          .where('v.patient_id IN (:...patientIds)', { patientIds })
          .select([
            'v.patientId',
            'v.chiefComplaint',
            'v.notes',
            'v.diagnosis',
            'v.vitals',
            'v.visitDate',
          ])
          .getMany()
      : [];

    // 3. Batch-fetch notes for all these patients (one query, no N+1)
    const notes = patientIds.length
      ? await this.noteRepository
          .createQueryBuilder('n')
          .where('n.patient_id IN (:...patientIds)', { patientIds })
          .select([
            'n.patientId',
            'n.title',
            'n.content',
            'n.summary',
            'n.followUpInstructions',
            'n.prescriptionDetails',
            'n.diagnosisCodes',
          ])
          .getMany()
      : [];

    // Group by patientId for O(1) lookup
    const visitsByPatient = new Map<string, VisitEntity[]>();
    for (const v of visits) {
      if (!visitsByPatient.has(v.patientId))
        visitsByPatient.set(v.patientId, []);
      visitsByPatient.get(v.patientId)!.push(v);
    }
    const notesByPatient = new Map<string, NoteEntity[]>();
    for (const n of notes) {
      if (!notesByPatient.has(n.patientId)) notesByPatient.set(n.patientId, []);
      notesByPatient.get(n.patientId)!.push(n);
    }

    const term = searchTerm.toLowerCase();

    // Helper function to extract a snippet
    const getSnippet = (text: string, term: string): string => {
      if (typeof text !== 'string') return '';
      const idx = text.toLowerCase().indexOf(term);
      if (idx === -1) return '';
      const start = Math.max(0, idx - 40);
      const end = Math.min(text.length, idx + term.length + 40);
      let snippet = text.substring(start, end).replace(/\n/g, ' ');
      if (start > 0) snippet = '...' + snippet;
      if (end < text.length) snippet = snippet + '...';
      return snippet;
    };

    // Helper function to format dates for comprehensive searching
    const formatSearchDate = (d: Date | string | null | undefined): string => {
      if (!d) return '';
      try {
        const dateObj = typeof d === 'string' ? new Date(d) : d;
        if (isNaN(dateObj.getTime())) return '';
        const iso = dateObj.toISOString().split('T')[0];
        const frShort = new Intl.DateTimeFormat('fr-FR').format(dateObj);
        const frLong = new Intl.DateTimeFormat('fr-FR', {
          day: 'numeric',
          month: 'long',
          year: 'numeric',
        }).format(dateObj);
        return `${iso} ${frShort} ${frLong}`.toLowerCase();
      } catch (e) {
        return String(d).toLowerCase();
      }
    };

    // 4. In-memory filter across ALL fields
    const filtered = allPatients.filter((p: any) => {
      // Patient profile fields (no matchReason needed as they are visible)
      const basicFields = [
        p.user?.firstName,
        p.user?.lastName,
        p.user?.phoneNumber,
        p.user?.email,
        p.firstName,
        p.lastName,
        p.phoneNumber,
        formatSearchDate(p.dateOfBirth),
        p.gender,
        formatSearchDate(p.createdAt),
      ].map((f) => (f || '').toString().toLowerCase());

      // Build full-name strings (user-linked and direct patient fields)
      const fullNames = [
        `${p.user?.firstName || ''} ${p.user?.lastName || ''}`.trim(),
        `${p.user?.lastName || ''} ${p.user?.firstName || ''}`.trim(),
        `${p.firstName || ''} ${p.lastName || ''}`.trim(),
        `${p.lastName || ''} ${p.firstName || ''}`.trim(),
      ].map((n) => n.toLowerCase());

      const searchableFields = [...basicFields, ...fullNames];

      // Single-word: any field contains it
      // Multi-word: every word must appear somewhere in any field
      const words = term.split(/\s+/).filter(Boolean);
      const matchesTerm =
        words.length <= 1
          ? searchableFields.some((f) => f.includes(term))
          : words.every((w) => searchableFields.some((f) => f.includes(w)));

      if (matchesTerm) return true;

      // Phone typed in another format (0555 12 34 56 vs stored 213555123456): compare the
      // 9 subscriber digits, partial input allowed once it is long enough to be meaningful.
      const termDigits = term.replace(/\D/g, '').replace(/^(213|0)/, '');
      if (termDigits.length >= 4 && /^[\d\s+()-]+$/.test(term)) {
        const phones = [p.user?.phoneNumber, p.phoneNumber].map((x) =>
          String(x || '').replace(/\D/g, '').replace(/^(213|0)/, ''),
        );
        if (phones.some((d) => d && d.includes(termDigits))) return true;
      }

      // Blood Type
      if (p.bloodType && String(p.bloodType).toLowerCase().includes(term)) {
        p.matchReason = `Groupe Sanguin: ${p.bloodType}`;
        return true;
      }

      // Height / Weight
      if (p.height && String(p.height).includes(term)) {
        p.matchReason = `Taille: ${p.height} cm`;
        return true;
      }
      if (p.weight && String(p.weight).includes(term)) {
        p.matchReason = `Poids: ${p.weight} kg`;
        return true;
      }

      // Check allergies
      const allergies = (p.allergies || []).join(', ');
      if (allergies.toLowerCase().includes(term)) {
        p.matchReason = `Allergy: ${getSnippet(allergies, term)}`;
        return true;
      }

      // Check chronic conditions
      const chronics = (p.chronicConditions || []).join(', ');
      if (chronics.toLowerCase().includes(term)) {
        p.matchReason = `Condition: ${getSnippet(chronics, term)}`;
        return true;
      }

      // Check Address and Emergency Contacts
      const extraFields = [
        p.address,
        p.emergencyContactName,
        p.emergencyContactPhone,
        p.emergencyContactRelation,
      ].map((f) => (f || '').toString());
      const extraFound = extraFields.find((f) =>
        f.toLowerCase().includes(term),
      );
      if (extraFound) {
        p.matchReason = `Contact: ${getSnippet(extraFound, term)}`;
        return true;
      }

      // Visit fields
      const pVisits = visitsByPatient.get(p.id) || [];
      for (const v of pVisits) {
        if (v.chiefComplaint && v.chiefComplaint.toLowerCase().includes(term)) {
          p.matchReason = `Visit Motif: ${getSnippet(v.chiefComplaint, term)}`;
          return true;
        }
        if (v.notes && v.notes.toLowerCase().includes(term)) {
          p.matchReason = `Visit Note: ${getSnippet(v.notes, term)}`;
          return true;
        }
        const flatDiag = (v.diagnosis || [])
          .map((d: any) =>
            typeof d === 'string'
              ? d
              : `${d.name || ''} ${d.code || ''} ${d.description || ''}`,
          )
          .join(', ');
        if (flatDiag.toLowerCase().includes(term)) {
          p.matchReason = `Diagnosis: ${getSnippet(flatDiag, term)}`;
          return true;
        }
        if (v.visitDate) {
          const vDateStr = formatSearchDate(v.visitDate);
          if (vDateStr.includes(term)) {
            p.matchReason = `Visit Date: ${getSnippet(vDateStr, term)}`;
            return true;
          }
        }
        const vitalsStr = Object.values(v.vitals || {})
          .map(String)
          .join(' ');
        if (vitalsStr.toLowerCase().includes(term)) {
          p.matchReason = `Vitals: ${getSnippet(vitalsStr, term)}`;
          return true;
        }
      }

      // Note fields
      const pNotes = notesByPatient.get(p.id) || [];
      for (const n of pNotes) {
        const fullNote = [
          n.title || '',
          n.content || '',
          n.summary || '',
          n.followUpInstructions || '',
          n.prescriptionDetails || '',
          ...(n.diagnosisCodes || []),
        ].join(' ');
        if (fullNote.toLowerCase().includes(term)) {
          p.matchReason = `Medical Note: ${getSnippet(fullNote, term)}`;
          return true;
        }
      }

      return false;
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
   * Get all active doctor IDs for a patient
   */
  async getDoctorIdsForPatient(patientId: string): Promise<string[]> {
    const associations = await this.patientDoctorRepository.find({
      where: { patientId, isActive: true },
      select: ['doctorId'],
    });
    return associations.map((a) => a.doctorId);
  }

  /**
   * Check if a specific clinic has access to a patient via junction table
   */
  async hasClinicAccess(patientId: string, clinicId: string): Promise<boolean> {
    return this.doesClinicHavePatient(clinicId, patientId);
  }
}
