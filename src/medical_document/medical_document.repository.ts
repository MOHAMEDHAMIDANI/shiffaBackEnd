import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository, SelectQueryBuilder, Between, IsNull, Raw } from 'typeorm';
import { MedicalDocumentEntity } from './entity/medical_document.entity';
import { security_level } from 'src/common/enum/all.enum';

@Injectable()
export class MedicalDocumentRepository {
  constructor(
    @InjectRepository(MedicalDocumentEntity)
    private readonly medicalDocumentRepository: Repository<MedicalDocumentEntity>,
  ) {}

  async createDocument(
    document: Partial<MedicalDocumentEntity>,
  ): Promise<MedicalDocumentEntity> {
    return this.medicalDocumentRepository.save(document);
  }

  async findDocumentById(
    documentId: string,
  ): Promise<MedicalDocumentEntity | null> {
    return this.medicalDocumentRepository.findOne({
      where: { id: documentId },
      relations: ['user', 'appointment', 'verifiedBy', 'uploader'],
    });
  }

  async findDocumentByIdWithCrypto(
    documentId: string,
  ): Promise<MedicalDocumentEntity | null> {
    return this.medicalDocumentRepository
      .createQueryBuilder('doc')
      .addSelect([
        'doc.storagePath',
        'doc.manifestIv',
        'doc.manifestTag',
        'doc.manifestKeyVersion',
        'doc.dataKey',
        'doc.encryptionMetadata',
      ])
      .leftJoinAndSelect('doc.user', 'user')
      .leftJoinAndSelect('doc.appointment', 'appointment')
      .leftJoinAndSelect('doc.verifiedBy', 'verifiedBy')
      .leftJoinAndSelect('doc.uploader', 'uploader')
      .where('doc.id = :documentId', { documentId })
      .getOne();
  }

  async findDocumentsByUserId(
    userId: string,
    page: number = 1,
    limit: number = 10,
  ): Promise<{ data: MedicalDocumentEntity[]; total: number }> {
    // Also include documents a clinic attached only to the patient record
    // (patient_id set, user_id empty) — e.g. uploaded before the account was linked.
    const [data, total] = await this.medicalDocumentRepository.findAndCount({
      where: [
        { userId, isArchived: false },
        { userId: IsNull(), isArchived: false, patientId: Raw((alias) => `${alias} IN (SELECT id FROM patient WHERE user_id = :uid)`, { uid: userId }) },
      ],
      relations: ['user', 'patient', 'appointment', 'verifiedBy', 'uploader', 'branch', 'branch.clinic'],
      order: { createdAt: 'DESC' },
      skip: (page - 1) * limit,
      take: limit,
    });
    return { data, total };
  }

  async findDocumentsByPatientId(
    patientId: string,
    page: number = 1,
    limit: number = 10,
  ): Promise<{ data: MedicalDocumentEntity[]; total: number }> {
    const [data, total] = await this.medicalDocumentRepository.findAndCount({
      where: { patientId },
      relations: ['user', 'patient', 'appointment', 'verifiedBy', 'uploader'],
      order: { createdAt: 'DESC' },
      skip: (page - 1) * limit,
      take: limit,
    });
    return { data, total };
  }

  async findDocumentsByPatientOrUser(
    patientId: string,
    userId?: string,
    page: number = 1,
    limit: number = 10,
    branchId?: string,
    visitId?: string,
    includeGeneral: boolean = false,
  ): Promise<{ data: MedicalDocumentEntity[]; total: number }> {
    let whereConditions: any[] = [];
    if (patientId) whereConditions.push({ patientId, isArchived: false });
    if (userId) whereConditions.push({ userId, isArchived: false });

    if (whereConditions.length === 0) {
      return { data: [], total: 0 };
    }

    // If branchId is provided, filter strictly by that branch
    if (branchId) {
      whereConditions = whereConditions.map((c) => ({
        ...c,
        branchId,
      }));
    }

    if (visitId) {
      whereConditions = whereConditions.map((c) => ({
        ...c,
        visitId,
      }));
    }

    const [data, total] = await this.medicalDocumentRepository.findAndCount({
      where: whereConditions,
      relations: ['user', 'patient', 'appointment', 'verifiedBy', 'uploader'],
      order: { createdAt: 'DESC' },
      skip: (page - 1) * limit,
      take: limit,
    });
    return { data, total };
  }

  async migrateDocumentsToUser(
    patientId: string,
    userId: string,
  ): Promise<number> {
    const result = await this.medicalDocumentRepository.update(
      { patientId, userId: null as any },
      { userId },
    );
    return result.affected || 0;
  }

  async findDocumentsByBranch(
    branchId: string,
    page: number = 1,
    limit: number = 10,
  ): Promise<{ data: MedicalDocumentEntity[]; total: number }> {
    // Use direct branchId column (preferred) with fallback to appointment join for legacy data
    const query = this.medicalDocumentRepository
      .createQueryBuilder('doc')
      .leftJoinAndSelect('doc.user', 'user')
      .leftJoinAndSelect('doc.patient', 'patient')
      .leftJoinAndSelect('doc.appointment', 'appointment')
      .leftJoinAndSelect('doc.verifiedBy', 'verifiedBy')
      .where('doc.branch_id = :branchId', { branchId })
      .orWhere('appointment.branch_id = :branchId', { branchId })
      .orderBy('doc.createdAt', 'DESC')
      .skip((page - 1) * limit)
      .take(limit);

    const [data, total] = await query.getManyAndCount();
    return { data, total };
  }

  async findDocumentByHash(
    fileHash: string,
  ): Promise<MedicalDocumentEntity | null> {
    return this.medicalDocumentRepository.findOne({
      where: { fileHash },
    });
  }

  async updateDocument(
    documentId: string,
    updateData: Partial<MedicalDocumentEntity>,
  ): Promise<MedicalDocumentEntity> {
    await this.medicalDocumentRepository.update(documentId, updateData);
    return this.findDocumentById(documentId);
  }

  /**
   * Atomically promotes a v1 document to v2 format.
   * Only updates when formatVersion is still 1 (optimistic lock) to prevent
   * duplicate migrations if two processes race on the same document.
   * Returns the number of affected rows (0 = aborted, 1 = success).
   */
  async updateFormatVersion(
    documentId: string,
    expectedCurrentVersion: number,
    updateData: {
      formatVersion: number;
      storagePath: string;
      manifestIv: string;
      manifestTag: string;
      manifestKeyVersion: string;
      dataKey?: string | null;
      v1MigratedAt: Date;
    },
  ): Promise<number> {
    const result = await this.medicalDocumentRepository.update(
      { id: documentId, formatVersion: expectedCurrentVersion },
      updateData,
    );
    return result.affected ?? 0;
  }

  /** Record which master key a pre-column document uses (only if still unknown). */
  async setManifestKeyVersionIfUnset(documentId: string, version: string): Promise<void> {
    await this.medicalDocumentRepository
      .createQueryBuilder()
      .update()
      .set({ manifestKeyVersion: version })
      .where('id = :id', { id: documentId })
      .andWhere('manifest_key_version IS NULL')
      .execute();
  }

  async archiveDocument(documentId: string): Promise<MedicalDocumentEntity> {
    const document = await this.medicalDocumentRepository.update(documentId, {
      expiresAt: new Date(),
      isArchived: true,
    });
    return this.findDocumentById(documentId);
  }

  async verifyDocument(
    documentId: string,
    verifiedById: string,
  ): Promise<MedicalDocumentEntity> {
    return this.updateDocument(documentId, {
      isVerified: true,
      verifiedById,
    });
  }

  async searchDocuments(
    userId: string,
    searchTerm: string,
    documentType?: string,
    securityLevel?: security_level,
    page: number = 1,
    limit: number = 10,
  ): Promise<{ data: MedicalDocumentEntity[]; total: number }> {
    let query = this.medicalDocumentRepository
      .createQueryBuilder('doc')
      .leftJoinAndSelect('doc.user', 'user')
      .leftJoinAndSelect('doc.appointment', 'appointment')
      .leftJoinAndSelect('doc.verifiedBy', 'verifiedBy')
      .where('doc.user_id = :userId', { userId });

    if (searchTerm && searchTerm.trim().length > 0) {
      query = query.andWhere(
        '(LOWER(doc.title) LIKE LOWER(:searchTerm) OR LOWER(doc.description) LIKE LOWER(:searchTerm) OR LOWER(doc.documentType) LIKE LOWER(:searchTerm))',
        { searchTerm: `%${searchTerm}%` },
      );
    }

    if (documentType) {
      query = query.andWhere('LOWER(doc.documentType) = LOWER(:documentType)', {
        documentType,
      });
    }

    if (securityLevel) {
      query = query.andWhere('doc.securityLevel = :securityLevel', {
        securityLevel,
      });
    }

    query = query
      .orderBy('doc.createdAt', 'DESC')
      .skip((page - 1) * limit)
      .take(limit);

    const [data, total] = await query.getManyAndCount();
    return { data, total };
  }

  async findDocumentsByDateRange(
    userId: string,
    startDate: Date,
    endDate: Date,
    page: number = 1,
    limit: number = 10,
  ): Promise<{ data: MedicalDocumentEntity[]; total: number }> {
    const [data, total] = await this.medicalDocumentRepository.findAndCount({
      where: {
        userId,
        createdAt: Between(new Date(startDate), new Date(endDate)),
      },
      relations: ['user', 'appointment', 'verifiedBy', 'uploader'],
      order: { createdAt: 'DESC' },
      skip: (page - 1) * limit,
      take: limit,
    });
    return { data, total };
  }

  async findDocumentsByAppointment(
    appointmentId: string,
  ): Promise<MedicalDocumentEntity[]> {
    return this.medicalDocumentRepository.find({
      where: { appointmentId },
      relations: ['user', 'appointment', 'verifiedBy', 'uploader'],
      order: { createdAt: 'DESC' },
    });
  }

  async findDocumentsByTags(
    userId: string,
    tags: string[],
    page: number = 1,
    limit: number = 10,
  ): Promise<{ data: MedicalDocumentEntity[]; total: number }> {
    const query = this.medicalDocumentRepository
      .createQueryBuilder('doc')
      .leftJoinAndSelect('doc.user', 'user')
      .leftJoinAndSelect('doc.appointment', 'appointment')
      .leftJoinAndSelect('doc.verifiedBy', 'verifiedBy')
      .where('doc.user_id = :userId', { userId });

    // For array containment in PostgreSQL
    tags.forEach((tag, index) => {
      query.andWhere(`:tag${index} = ANY(doc.tags)`, {
        [`tag${index}`]: tag,
      });
    });

    const [data, total] = await query
      .orderBy('doc.createdAt', 'DESC')
      .skip((page - 1) * limit)
      .take(limit)
      .getManyAndCount();

    return { data, total };
  }

  async findUnverifiedDocuments(
    page: number = 1,
    limit: number = 10,
  ): Promise<{ data: MedicalDocumentEntity[]; total: number }> {
    const [data, total] = await this.medicalDocumentRepository.findAndCount({
      where: { isVerified: false },
      relations: ['user', 'appointment', 'verifiedBy', 'uploader'],
      order: { createdAt: 'DESC' },
      skip: (page - 1) * limit,
      take: limit,
    });
    return { data, total };
  }

  async countDocumentsByUser(userId: string): Promise<number> {
    return this.medicalDocumentRepository.count({
      where: { userId },
    });
  }

  async deleteDocument(documentId: string): Promise<void> {
    await this.medicalDocumentRepository.delete(documentId);
  }

  async findDocumentByPublicToken(
    token: string,
  ): Promise<MedicalDocumentEntity | null> {
    if (!token || token.length > 64) return null;
    const doc = await this.medicalDocumentRepository.findOne({
      where: { publicToken: token, isArchived: false },
    });
    if (!doc) return null;
    // Time-limited share link (private document shared on purpose).
    if (doc.publicTokenExpiresAt) return doc.publicTokenExpiresAt > new Date() ? doc : null;
    // Legacy: token of a PUBLIC document.
    return doc.securityLevel === security_level.PUBLIC ? doc : null;
  }

  /**
   * Signed radiology report that goes with a shared document (the study
   * images or the report itself). Only FINAL / ADDENDUM reports, never drafts.
   */
  async findSignedReportForDocument(documentId: string): Promise<{
    findings: string | null;
    impression: string | null;
    recommendations: string | null;
    addendum: string | null;
    addendumAt: Date | null;
    signedAt: Date | null;
    isCritical: boolean;
    radiologist: string | null;
    facility: string | null;
    accessionNumber: string | null;
  } | null> {
    const rows = await this.medicalDocumentRepository
      .query(
        `SELECT r.findings, r.impression, r.recommendations, r.addendum_text, r.addendum_at,
                r.finalized_at, r.is_critical, u."firstName" AS rad_first, u."lastName" AS rad_last,
                c.name AS facility, o.accession_number
           FROM radiology_result r
           JOIN ancillary_order o ON o.id = r.order_id
           LEFT JOIN "user" u ON u.id = r.radiologist_id
           LEFT JOIN clinic c ON c.id = COALESCE(o.destination_clinic_id, o.clinic_id)
          WHERE r.report_status IN ('FINAL', 'ADDENDUM')
            AND (r.result_document_id = $1
                 OR r.order_id IN (SELECT s.order_id FROM imaging_study s WHERE s.document_id = $1 AND s.order_id IS NOT NULL
                                   AND s.superseded_at IS NULL AND s.review_state IS DISTINCT FROM 'PENDING'))
          ORDER BY r.version DESC, r.finalized_at DESC NULLS LAST
          LIMIT 1`,
        [documentId],
      )
      .catch(() => []);
    const r = rows?.[0];
    if (!r) return null;
    const name = [r.rad_first, r.rad_last].filter(Boolean).join(' ').trim();
    return {
      findings: r.findings ?? null,
      impression: r.impression ?? null,
      recommendations: r.recommendations ?? null,
      addendum: r.addendum_text ?? null,
      addendumAt: r.addendum_at ?? null,
      signedAt: r.finalized_at ?? null,
      isCritical: !!r.is_critical,
      radiologist: name || null,
      facility: r.facility ?? null,
      accessionNumber: r.accession_number ?? null,
    };
  }
}
