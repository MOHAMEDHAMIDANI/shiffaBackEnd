import {
  BadRequestException,
  Injectable,
  NotFoundException,
  ForbiddenException,
  ConflictException,
} from '@nestjs/common';
import { MedicalDocumentRepository } from './medical_document.repository';
import { MedicalDocumentEntity } from './entity/medical_document.entity';
import { CreateMedicalDocumentDto } from './dto/create-medical_document.dto';
import { UpdateMedicalDocumentDto } from './dto/update-medical_document.dto';
import { security_level } from 'src/common/enum/all.enum';
import { FileEncryptionService } from 'src/encryption/file-encryption.service';
import * as crypto from 'crypto';
import * as fs from 'fs/promises';

@Injectable()
export class MedicalDocumentService {
  constructor(
    private readonly documentRepository: MedicalDocumentRepository,
    private readonly fileEncryptionService: FileEncryptionService,
  ) {}

  async uploadDocument(
    createDto: CreateMedicalDocumentDto,
  ): Promise<MedicalDocumentEntity> {
    // Validate file extension
    const allowedExtensions = ['pdf', 'jpg', 'jpeg', 'png', 'dicom', 'tiff', 'tif'];
    if (!allowedExtensions.includes(createDto.fileExtension.toLowerCase())) {
      throw new BadRequestException(
        `File type ${createDto.fileExtension} is not allowed. Allowed types: ${allowedExtensions.join(', ')}`,
      );
    }

    // Validate file size (50MB max)
    const maxFileSize = 50 * 1024 * 1024; // 50MB
    if (createDto.fileSize > maxFileSize) {
      throw new BadRequestException(
        `File size exceeds maximum limit of 50MB. Received: ${(createDto.fileSize / 1024 / 1024).toFixed(2)}MB`,
      );
    }

    // Check for duplicate file
    const existingDoc = await this.documentRepository.findDocumentByHash(
      createDto.fileHash,
    );
    if (existingDoc) {
      throw new ConflictException(
        `Document with this hash already exists (ID: ${existingDoc.id})`,
      );
    }

    // Encrypt file before storing (if local file path provided)
    let encryptionMetadata = null;
    let encryptedFileUrl = createDto.fileUrl;
    
    if (createDto.fileUrl && createDto.fileUrl.startsWith('/')) {
      try {
        const fileMetadata = await this.fileEncryptionService.encryptFile(
          createDto.fileUrl,
          `${createDto.fileUrl}.encrypted`,
          {
            originalName: createDto.title,
            mimeType: this.getMimeType(createDto.fileExtension),
          },
        );
        encryptionMetadata = fileMetadata;
        // Update file URL to point to encrypted file
        encryptedFileUrl = `${createDto.fileUrl}.encrypted`;
      } catch (error) {
        throw new BadRequestException(`File encryption failed: ${error.message}`);
      }
    }

    // Create document
    const document = await this.documentRepository.createDocument({
      ...createDto,
      fileUrl: encryptedFileUrl,
      encryptionMetadata: encryptionMetadata ? JSON.stringify(encryptionMetadata) : null,
      securityLevel: createDto.securityLevel || security_level.PRIVATE,
      expiresAt: createDto.expiresAt ? new Date(createDto.expiresAt) : null,
      documentDate: new Date(createDto.documentDate),
    });

    return document;
  }

  async getDocumentById(documentId: string): Promise<MedicalDocumentEntity> {
    const document = await this.documentRepository.findDocumentById(documentId);
    if (!document) {
      throw new NotFoundException(`Document with ID ${documentId} not found`);
    }
    return document;
  }

  async getUserDocuments(
    userId: string,
    page: number = 1,
    limit: number = 10,
  ): Promise<{ data: MedicalDocumentEntity[]; total: number }> {
    if (!userId) {
      throw new BadRequestException('User ID is required');
    }
    return this.documentRepository.findDocumentsByUserId(userId, page, limit);
  }

  async searchDocuments(
    userId: string,
    searchTerm: string,
    documentType?: string,
    securityLevel?: security_level,
    page: number = 1,
    limit: number = 10,
  ): Promise<{ data: MedicalDocumentEntity[]; total: number }> {
    if (!userId) {
      throw new BadRequestException('User ID is required');
    }
    if (!searchTerm || searchTerm.trim().length === 0) {
      throw new BadRequestException('Search term is required');
    }

    return this.documentRepository.searchDocuments(
      userId,
      searchTerm,
      documentType,
      securityLevel,
      page,
      limit,
    );
  }

  async updateDocumentMetadata(
    documentId: string,
    updateDto: UpdateMedicalDocumentDto,
    userId: string,
  ): Promise<MedicalDocumentEntity> {
    const document = await this.getDocumentById(documentId);

    // Authorization: only uploader or admin can update
    if (document.uploaderId !== userId && document.userId !== userId) {
      throw new ForbiddenException('You do not have permission to update this document');
    }

    // Prevent changing critical fields
    const updateData: any = {
      title: updateDto.title || document.title,
      description: updateDto.description || document.description,
      tags: updateDto.tags || document.tags,
      securityLevel: updateDto.securityLevel || document.securityLevel,
    };

    return this.documentRepository.updateDocument(documentId, updateData);
  }

  async verifyDocument(
    documentId: string,
    verifiedById: string,
  ): Promise<MedicalDocumentEntity> {
    const document = await this.getDocumentById(documentId);

    if (document.isVerified) {
      throw new BadRequestException('Document is already verified');
    }

    return this.documentRepository.verifyDocument(documentId, verifiedById);
  }

  async archiveDocument(
    documentId: string,
    userId: string,
  ): Promise<MedicalDocumentEntity> {
    const document = await this.getDocumentById(documentId);

    // Authorization: only uploader or admin can archive
    if (document.uploaderId !== userId && document.userId !== userId) {
      throw new ForbiddenException('You do not have permission to archive this document');
    }

    return this.documentRepository.archiveDocument(documentId);
  }

  async getDocumentsByDateRange(
    userId: string,
    startDate: Date,
    endDate: Date,
    page: number = 1,
    limit: number = 10,
  ): Promise<{ data: MedicalDocumentEntity[]; total: number }> {
    if (!userId) {
      throw new BadRequestException('User ID is required');
    }

    if (!startDate || !endDate) {
      throw new BadRequestException('Start and end dates are required');
    }

    if (startDate > endDate) {
      throw new BadRequestException('Start date must be before end date');
    }

    return this.documentRepository.findDocumentsByDateRange(
      userId,
      startDate,
      endDate,
      page,
      limit,
    );
  }

  async getDocumentsByAppointment(appointmentId: string): Promise<MedicalDocumentEntity[]> {
    if (!appointmentId) {
      throw new BadRequestException('Appointment ID is required');
    }
    return this.documentRepository.findDocumentsByAppointment(appointmentId);
  }

  async getDocumentsByTags(
    userId: string,
    tags: string[],
    page: number = 1,
    limit: number = 10,
  ): Promise<{ data: MedicalDocumentEntity[]; total: number }> {
    if (!userId) {
      throw new BadRequestException('User ID is required');
    }

    if (!tags || tags.length === 0) {
      throw new BadRequestException('At least one tag is required');
    }

    return this.documentRepository.findDocumentsByTags(userId, tags, page, limit);
  }

  async getUnverifiedDocuments(
    page: number = 1,
    limit: number = 10,
  ): Promise<{ data: MedicalDocumentEntity[]; total: number }> {
    return this.documentRepository.findUnverifiedDocuments(page, limit);
  }

  async getUserDocumentCount(userId: string): Promise<number> {
    if (!userId) {
      throw new BadRequestException('User ID is required');
    }
    return this.documentRepository.countDocumentsByUser(userId);
  }

  async generateFileHash(fileBuffer: Buffer): Promise<string> {
    return crypto.createHash('sha256').update(fileBuffer).digest('hex');
  }

  private getMimeType(extension: string): string {
    const mimeTypes: Record<string, string> = {
      pdf: 'application/pdf',
      jpg: 'image/jpeg',
      jpeg: 'image/jpeg',
      png: 'image/png',
      dicom: 'application/dicom',
      tiff: 'image/tiff',
      tif: 'image/tiff',
    };
    return mimeTypes[extension.toLowerCase()] || 'application/octet-stream';
  }

  async decryptAndGetDocument(
    documentId: string,
    outputPath: string,
  ): Promise<void> {
    const document = await this.getDocumentById(documentId);
    
    if (!document.encryptionMetadata) {
      // File not encrypted, just copy or return path
      return;
    }

    try {
      const metadata = JSON.parse(document.encryptionMetadata);
      await this.fileEncryptionService.decryptFile(
        document.fileUrl,
        outputPath,
        metadata,
      );
    } catch (error) {
      throw new BadRequestException(
        `Failed to decrypt document: ${error.message}`,
      );
    }
  }

  async canUserAccessDocument(
    documentId: string,
    userId: string,
  ): Promise<boolean> {
    const document = await this.getDocumentById(documentId);

    // Document owner always has access
    if (document.userId === userId) {
      return true;
    }

    // Check security level
    if (document.securityLevel === security_level.PUBLIC) {
      return true;
    }

    // Only uploader, owner, and verified doctors can access private documents
    if (document.securityLevel === security_level.PRIVATE) {
      return document.uploaderId === userId || document.userId === userId;
    }

    return false;
  }

  async deleteDocument(documentId: string, userId: string): Promise<void> {
    const document = await this.getDocumentById(documentId);

    // Authorization: only uploader or owner can delete
    if (document.uploaderId !== userId && document.userId !== userId) {
      throw new ForbiddenException('You do not have permission to delete this document');
    }

    await this.documentRepository.deleteDocument(documentId);
  }
}
