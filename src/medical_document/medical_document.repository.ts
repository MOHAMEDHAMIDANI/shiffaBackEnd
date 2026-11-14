import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository, SelectQueryBuilder, Between, IsNull } from 'typeorm';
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
    const [data, total] = await this.medicalDocumentRepository.findAndCount({
      where: { userId },
      relations: ['user', 'patient', 'appointment', 'verifiedBy', 'uploader'],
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
      v1MigratedAt: Date;
    },
  ): Promise<number> {
    const result = await this.medicalDocumentRepository.update(
      { id: documentId, formatVersion: expectedCurrentVersion },
      updateData,
    );
    return result.affected ?? 0;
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
    return this.medicalDocumentRepository.findOne({
      where: {
        publicToken: token,
        securityLevel: security_level.PUBLIC,
        isArchived: false,
      },
    });
  }
}
