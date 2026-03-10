import {
  BadRequestException,
  Injectable,
  Logger,
  NotFoundException,
  ForbiddenException,
  ConflictException,
  StreamableFile,
} from '@nestjs/common';
import { MedicalDocumentRepository } from './medical_document.repository';
import { MedicalDocumentEntity } from './entity/medical_document.entity';
import { CreateMedicalDocumentDto } from './dto/create-medical_document.dto';
import { UpdateMedicalDocumentDto } from './dto/update-medical_document.dto';
import { security_level, uploader_type, permission_type } from 'src/common/enum/all.enum';
import { FileEncryptionService } from 'src/encryption/file-encryption.service';
import { DocumentPermissionService } from 'src/document_permission/document_permission.service';
import { UserRepository } from 'src/user/user.repository';
import { DoctorRepository } from 'src/doctor/doctor.repository';
import { PDFDocument, rgb, StandardFonts, degrees } from 'pdf-lib';
import * as crypto from 'crypto';
import * as fs from 'fs/promises';
import { createReadStream } from 'fs';
import * as path from 'path';

// TODO: Replace this local upload directory with S3 bucket storage
const LOCAL_UPLOAD_DIR = path.join(process.cwd(), 'uploads', 'medical-documents');

@Injectable()
export class MedicalDocumentService {
  private readonly logger = new Logger(MedicalDocumentService.name);

  constructor(
    private readonly documentRepository: MedicalDocumentRepository,
    private readonly fileEncryptionService: FileEncryptionService,
    private readonly documentPermissionService: DocumentPermissionService,
    private readonly userRepository: UserRepository,
    private readonly doctorRepository: DoctorRepository,
  ) {
    // Ensure upload directory exists on startup
    this.ensureUploadDir();
  }

  /**
   * TODO: Remove this when migrating to S3 — S3 handles directory/bucket creation separately.
   */
  private async ensureUploadDir(): Promise<void> {
    try {
      await fs.mkdir(LOCAL_UPLOAD_DIR, { recursive: true });
    } catch (error) {
      // Directory already exists or cannot be created
    }
  }

  /**
   * Upload a file locally with encryption.
   * The file buffer is encrypted and stored on disk.
   *
   * TODO: Replace local disk writes with S3 putObject calls.
   *       The encryption should still happen before upload to S3.
   */
  async uploadFileLocally(
    file: Express.Multer.File,
    metadata: {
      userId?: string;
      patientId?: string;
      clinicId?: string;
      uploaderId: string;
      uploaderType: string;
      documentType: string;
      title: string;
      description?: string;
      securityLevel?: security_level;
      documentDate: string;
      tags?: string[];
    },
  ): Promise<MedicalDocumentEntity> {
    // Must have at least one: userId or patientId
    if (!metadata.userId && !metadata.patientId) {
      throw new BadRequestException(
        'Either userId or patientId is required to upload a document.',
      );
    }
    // Validate file extension
    const allowedExtensions = ['pdf', 'jpg', 'jpeg', 'png', 'dicom', 'tiff', 'tif', 'doc', 'docx'];
    const fileExtension = file.originalname.split('.').pop()?.toLowerCase() || '';
    if (!allowedExtensions.includes(fileExtension)) {
      throw new BadRequestException(
        `File type ${fileExtension} is not allowed. Allowed types: ${allowedExtensions.join(', ')}`,
      );
    }

    // Validate that the userId refers to an existing user (only if provided)
    if (metadata.userId) {
      const userExists = await this.userRepository.findOneById(metadata.userId);
      if (!userExists) {
        throw new BadRequestException(
          `User with ID ${metadata.userId} does not exist.`,
        );
      }
    }

    // Validate file size (50MB max)
    const maxFileSize = 50 * 1024 * 1024;
    if (file.size > maxFileSize) {
      throw new BadRequestException(
        `File size exceeds maximum limit of 50MB. Received: ${(file.size / 1024 / 1024).toFixed(2)}MB`,
      );
    }

    // Generate file hash from buffer
    const fileHash = crypto.createHash('sha256').update(file.buffer).digest('hex');

    // Check for duplicate file
    const existingDoc = await this.documentRepository.findDocumentByHash(fileHash);
    if (existingDoc) {
      throw new ConflictException(
        `Document with this hash already exists (ID: ${existingDoc.id})`,
      );
    }

    // Generate unique filename
    const uniqueId = crypto.randomUUID();
    const encryptedFileName = `${uniqueId}.enc`;
    const encryptedFilePath = path.join(LOCAL_UPLOAD_DIR, encryptedFileName);

    // Encrypt the file buffer using FileEncryptionService
    const { encrypted, metadata: encryptionMetadata } = this.fileEncryptionService.encryptBuffer(
      file.buffer,
      {
        originalName: file.originalname,
        mimeType: file.mimetype,
      },
    );

    // TODO: Replace this local fs.writeFile with S3 putObject
    //       e.g. await s3Client.send(new PutObjectCommand({ Bucket, Key: encryptedFileName, Body: encrypted }))
    await fs.writeFile(encryptedFilePath, encrypted);

    // Save metadata file alongside encrypted file
    // TODO: When using S3, store metadata in the DB only (already done via encryptionMetadata column)
    await fs.writeFile(
      `${encryptedFilePath}.meta`,
      JSON.stringify(encryptionMetadata, null, 2),
    );

    // TODO: Replace this local file path with S3 object key or URL
    //       e.g. fileUrl = `s3://${bucket}/${encryptedFileName}` or a presigned URL
    const fileUrl = encryptedFilePath;

    // Create document record in database
    const document = await this.documentRepository.createDocument({
      userId: metadata.userId || null,
      patientId: metadata.patientId || null,
      clinicId: metadata.clinicId || null,
      uploaderId: metadata.uploaderId,
      uploaderType: metadata.uploaderType as uploader_type,
      documentType: metadata.documentType,
      title: metadata.title,
      fileUrl,
      fileHash,
      fileSize: file.size,
      fileExtension,
      description: metadata.description || null,
      securityLevel: metadata.securityLevel || security_level.PRIVATE,
      documentDate: new Date(metadata.documentDate),
      tags: metadata.tags || [],
      encryptionMetadata: encryptionMetadata as any,
    });

    // Auto-grant VIEW + DOWNLOAD permissions to the uploader so they can
    // immediately access the document without a separate permission request.
    try {
      const permissionExpiry = new Date(Date.now() + 365 * 24 * 60 * 60 * 1000); // 1 year

      await this.documentPermissionService.grantPermission({
        documentId: document.id,
        granteeId: metadata.uploaderId,
        granteeType: metadata.uploaderType as uploader_type,
        permission: permission_type.VIEW,
        expiresAt: permissionExpiry.toISOString(),
        grantedById: metadata.uploaderId,
        patientId: metadata.userId || metadata.patientId,
        purpose: 'Auto-granted on document upload',
        allowedActions: ['VIEW', 'DOWNLOAD', 'EDIT'],
      });

      // Also grant permission to the patient (document owner) if different from uploader
      if (metadata.userId && metadata.userId !== metadata.uploaderId) {
        await this.documentPermissionService.grantPermission({
          documentId: document.id,
          granteeId: metadata.userId,
          granteeType: uploader_type.USER,
          permission: permission_type.VIEW,
          expiresAt: permissionExpiry.toISOString(),
          grantedById: metadata.uploaderId,
          patientId: metadata.userId,
          purpose: 'Auto-granted to patient on document upload',
          allowedActions: ['VIEW', 'DOWNLOAD'],
        });
      }

      this.logger.log(
        `Auto-granted permissions for document ${document.id} to uploader ${metadata.uploaderId}`,
      );
    } catch (error: any) {
      // Log but don't fail the upload if permission grant fails
      this.logger.error(
        `Failed to auto-grant permissions for document ${document.id}: ${error.message}`,
      );
    }

    return document;
  }

  /**
   * Download and decrypt a locally stored document.
   *
   * TODO: Replace local fs.readFile with S3 getObject.
   *       Decrypt the S3 object body buffer and stream it back.
   */
  async downloadDecryptedDocument(
    documentId: string,
    res: any,
    requestingUserId?: string,
  ): Promise<StreamableFile> {
    const document = await this.getDocumentById(documentId);

    if (!document.fileUrl) {
      throw new BadRequestException('Document has no associated file');
    }

    // Check if the file exists locally
    // TODO: Replace with S3 getObject when migrating
    try {
      await fs.access(document.fileUrl);
    } catch {
      throw new NotFoundException('Document file not found on disk');
    }

    // Read the encrypted file
    // TODO: Replace with S3 getObject body
    const encryptedBuffer = await fs.readFile(document.fileUrl);

    if (!document.encryptionMetadata) {
      // File not encrypted, serve as-is
      const mimeType = this.getMimeType(document.fileExtension);
      res.set({
        'Content-Type': mimeType,
        'Content-Disposition': `attachment; filename="${document.title}.${document.fileExtension}"`,
      });
      return new StreamableFile(encryptedBuffer);
    }

    // Decrypt the file
    try {
      // The encryption transformer on the entity already decrypts + parses the JSON,
      // so document.encryptionMetadata is an object, not a string.
      const metadata = typeof document.encryptionMetadata === 'string'
        ? JSON.parse(document.encryptionMetadata)
        : document.encryptionMetadata;
      let decryptedBuffer = this.fileEncryptionService.decryptBuffer(encryptedBuffer, metadata as any);

      const mimeType = metadata.mimeType || this.getMimeType(document.fileExtension);

      // Apply watermark to PDF files with the requesting user's name
      if (document.fileExtension === 'pdf' && requestingUserId) {
        decryptedBuffer = await this.applyPdfWatermark(decryptedBuffer, requestingUserId);
      }

      res.set({
        'Content-Type': mimeType,
        'Content-Disposition': `attachment; filename="${document.title}.${document.fileExtension}"`,
        'Content-Length': decryptedBuffer.length,
      });
      return new StreamableFile(decryptedBuffer);
    } catch (error: any) {
      throw new BadRequestException(`Failed to decrypt document: ${error.message}`);
    }
  }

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
      } catch (error: any) {
        throw new BadRequestException(`File encryption failed: ${error.message}`);
      }
    }

    // Create document
    const document = await this.documentRepository.createDocument({
      ...createDto,
      fileUrl: encryptedFileUrl,
      encryptionMetadata: encryptionMetadata ? encryptionMetadata as any : null,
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

  async getPatientDocuments(
    patientId: string,
    page: number = 1,
    limit: number = 10,
    clinicId?: string,
  ): Promise<{ data: MedicalDocumentEntity[]; total: number }> {
    if (!patientId) {
      throw new BadRequestException('Patient ID is required');
    }
    return this.documentRepository.findDocumentsByPatientOrUser(patientId, undefined, page, limit, clinicId);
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

  /**
   * Legacy decrypt method — kept for backward compatibility.
   * Prefer using downloadDecryptedDocument() for streaming responses.
   *
   * TODO: Remove this method when fully migrated to the new download flow.
   */
  async decryptAndGetDocument(
    documentId: string,
    outputPath: string,
  ): Promise<void> {
    const document = await this.getDocumentById(documentId);
    
    if (!document.encryptionMetadata) {
      return;
    }

    try {
      const metadata = typeof document.encryptionMetadata === 'string'
        ? JSON.parse(document.encryptionMetadata)
        : document.encryptionMetadata;
      await this.fileEncryptionService.decryptFile(
        document.fileUrl,
        outputPath,
        metadata,
      );
    } catch (error: any) {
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

  /**
   * Apply a diagonal watermark on every page of a PDF with the requesting user's full name
   * and a timestamp. This helps trace who downloaded/viewed the document.
   */
  private async applyPdfWatermark(
    pdfBuffer: Buffer,
    userId: string,
  ): Promise<Buffer> {
    try {
      // Look up the user's name for the watermark — traces who viewed/downloaded
      let watermarkText = `ID: ${userId}`;
      try {
        const user = await this.userRepository.findOneById(userId);
        if (user) {
          watermarkText = `${user.firstName} ${user.lastName}`.trim();
        }
      } catch {
        // If lookup fails, fall back to userId
      }

      const timestamp = new Date().toISOString().replace('T', ' ').substring(0, 19);
      watermarkText = `${watermarkText} — ${timestamp}`;

      const pdfDoc = await PDFDocument.load(pdfBuffer);
      const font = await pdfDoc.embedFont(StandardFonts.Helvetica);
      const pages = pdfDoc.getPages();

      for (const page of pages) {
        const { width, height } = page.getSize();
        const fontSize = Math.min(width, height) * 0.04; // ~4% of smallest dimension

        // Draw diagonal watermark text across the page
        page.drawText(watermarkText, {
          x: width * 0.1,
          y: height * 0.5,
          size: fontSize,
          font,
          color: rgb(0.7, 0.7, 0.7),
          opacity: 0.3,
          rotate: degrees(45),
        });

        // Second watermark in lower area for extra coverage
        page.drawText(watermarkText, {
          x: width * 0.1,
          y: height * 0.2,
          size: fontSize * 0.8,
          font,
          color: rgb(0.7, 0.7, 0.7),
          opacity: 0.25,
          rotate: degrees(45),
        });
      }

      const watermarkedBytes = await pdfDoc.save();
      return Buffer.from(watermarkedBytes);
    } catch (error: any) {
      this.logger.warn(`Failed to apply watermark, returning original PDF: ${error.message}`);
      // Return original buffer if watermarking fails (e.g., encrypted/malformed PDF)
      return pdfBuffer;
    }
  }
}
