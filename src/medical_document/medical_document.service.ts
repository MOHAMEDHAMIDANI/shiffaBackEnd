import { DataSource } from 'typeorm';
import {
  BadRequestException,
  Injectable,
  Logger,
  NotFoundException,
  ForbiddenException,
  ConflictException,
  StreamableFile,
  Optional,
} from '@nestjs/common';
import { MedicalDocumentRepository } from './medical_document.repository';
import { MedicalDocumentEntity } from './entity/medical_document.entity';
import { CreateMedicalDocumentDto } from './dto/create-medical_document.dto';
import { UpdateMedicalDocumentDto } from './dto/update-medical_document.dto';
import {
  security_level,
  uploader_type,
  permission_type,
} from 'src/common/enum/all.enum';
import { FileEncryptionService, DATA_KEY_TAG } from 'src/encryption/file-encryption.service';
import { DocumentPermissionService } from 'src/document_permission/document_permission.service';
import { UserRepository } from 'src/user/user.repository';
import { DoctorRepository } from 'src/doctor/doctor.repository';
import { PDFDocument, rgb, StandardFonts, degrees } from 'pdf-lib';
import * as crypto from 'crypto';
import { Readable } from 'stream';
import { StorageService } from 'src/storage/storage.service';
import axios from 'axios';
import { PatientsGateway } from 'src/patient/patients.gateway';

@Injectable()
export class MedicalDocumentService {
  private readonly logger = new Logger(MedicalDocumentService.name);

  private readonly ALLOWED_EXTENSIONS = [
    'pdf',
    'jpg',
    'jpeg',
    'png',
    'dicom',
    'dcm',
    'tiff',
    'tif',
    'doc',
    'docx',
    'zip',
  ];

  constructor(
    private readonly documentRepository: MedicalDocumentRepository,
    private readonly fileEncryptionService: FileEncryptionService,
    private readonly documentPermissionService: DocumentPermissionService,
    private readonly userRepository: UserRepository,
    private readonly doctorRepository: DoctorRepository,
    private readonly storageService: StorageService,
    private readonly dataSource: DataSource,
    @Optional()
    private readonly patientsGateway?: PatientsGateway,
  ) {}

  async uploadFileLocally(
    file: Express.Multer.File,
    metadata: {
      userId?: string;
      patientId?: string;
      branchId?: string;
      uploaderId: string;
      uploaderType: string;
      documentType: string;
      title: string;
      description?: string;
      securityLevel?: security_level;
      documentDate: string;
      tags?: string[];
      visitId?: string;
    },
  ): Promise<MedicalDocumentEntity> {
    // Must have at least one: userId or patientId
    if (!metadata.userId && !metadata.patientId) {
      throw new BadRequestException(
        'Either userId or patientId is required to upload a document.',
      );
    }
    // Validate file extension
    const fileExtension =
      file.originalname.split('.').pop()?.toLowerCase() || '';
    if (!this.ALLOWED_EXTENSIONS.includes(fileExtension)) {
      throw new BadRequestException(
        `File type ${fileExtension} is not allowed. Allowed types: ${this.ALLOWED_EXTENSIONS.join(', ')}`,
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

    // Validate file size and ZIP magic bytes
    const isZip = fileExtension === 'zip';
    const maxFileSize = (isZip ? 500 : 50) * 1024 * 1024;
    if (file.size > maxFileSize) {
      throw new BadRequestException(
        `File size exceeds maximum limit of ${isZip ? '500MB' : '50MB'}. Received: ${(file.size / 1024 / 1024).toFixed(2)}MB`,
      );
    }

    if (isZip) {
      if (
        file.buffer.length < 4 ||
        file.buffer.readUInt32BE(0) !== 0x504b0304
      ) {
        throw new BadRequestException('Invalid ZIP file format.');
      }
    }

    // Generate file hash from buffer
    const fileHash = crypto
      .createHash('sha256')
      .update(file.buffer)
      .digest('hex');

    // Check for duplicate file
    const existingDoc =
      await this.documentRepository.findDocumentByHash(fileHash);
    if (existingDoc) {
      throw new ConflictException(
        `Document with this hash already exists (ID: ${existingDoc.id})`,
      );
    }

    // Generate unique filename and base storage path
    const uniqueId = crypto.randomUUID();
    const storagePath = `medoc/${uniqueId}`;

    // ─── v2 chunked encryption with this file's own data key ─────────────
    const dataKey = this.fileEncryptionService.createDataKey();
    const { ciphertext, manifest } =
      this.fileEncryptionService.encryptBufferChunkedWithKey(file.buffer, dataKey.key);

    const {
      encrypted: encManifest,
      iv: manifestIv,
      tag: manifestTag,
    } = this.fileEncryptionService.encryptManifest(manifest, DATA_KEY_TAG, dataKey.key);

    // Upload BOTH objects (each verified in storage), then the DB row.
    // If anything fails, whatever was stored is removed again: a document
    // either exists completely or not at all.
    let document: MedicalDocumentEntity;
    try {
    await this.storageService.uploadExactBuffer(
      'medoc',
      `${storagePath}.enc`,
      ciphertext,
      'application/octet-stream',
    );

    await this.storageService.uploadExactBuffer(
      'medoc',
      `${storagePath}.manifest.enc`,
      encManifest,
      'application/octet-stream',
    );

    // Generate a public token if the document is PUBLIC
    const isPublic =
      (metadata.securityLevel || security_level.PRIVATE) ===
      security_level.PUBLIC;
    const publicToken = isPublic ? crypto.randomUUID() : null;
    const publicTokenCreatedAt = isPublic ? new Date() : null;

    // Create document record in database
    document = await this.documentRepository.createDocument({
      userId: metadata.userId || null,
      patientId: metadata.patientId || null,
      branchId: metadata.branchId || null,
      uploaderId: metadata.uploaderId,
      uploaderType: metadata.uploaderType as uploader_type,
      documentType: metadata.documentType,
      title: metadata.title,
      // For v2, fileUrl is null and we use storagePath + formatVersion=2.
      fileUrl: '', // Will be ignored because formatVersion = 2
      storagePath,
      formatVersion: 2,
      manifestIv,
      manifestTag,
      manifestKeyVersion: DATA_KEY_TAG,
      dataKey: dataKey.stored,
      fileHash,
      fileSize: file.size,
      fileExtension,
      description: metadata.description || null,
      securityLevel: metadata.securityLevel || security_level.PRIVATE,
      documentDate: new Date(metadata.documentDate),
      visitId: metadata.visitId || null,
      tags: metadata.tags || [],
      publicToken,
      publicTokenCreatedAt,
    });
    } catch (e) {
      await this.removeStoredObjects(storagePath);
      throw e;
    }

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
        patientId: metadata.patientId || null,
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
          patientId: metadata.patientId || null,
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

    // Emit real-time event AFTER successful save + permission grants
    this.patientsGateway?.emitPatientEvent('patient:document_uploaded', {
      patientId: metadata.patientId,
      documentId: document.id,
      branchId: metadata.branchId,
      actorUserId: metadata.uploaderId,
    });

    return document;
  }

  /**
   * Upload a file from a Readable stream, encrypting it on the fly into 1MB chunks.
   */
  async uploadFileStreamed(
    fileStream: Readable,
    fileSize: number, // Total file size is needed upfront to validate limit
    fileExtension: string,
    metadata: {
      userId?: string;
      patientId?: string;
      branchId?: string;
      uploaderId: string;
      uploaderType: string;
      documentType: string;
      title: string;
      description?: string;
      securityLevel?: security_level;
      documentDate: string;
      tags?: string[];
      visitId?: string;
    },
  ): Promise<MedicalDocumentEntity> {
    // CLINIC-uploaded documents (e.g. DICOM archives) are not owned by a single
    // user or patient — they belong to the clinic itself. Skip the check for them.
    const isClinicUpload = metadata.uploaderType === uploader_type.CLINIC;
    if (!isClinicUpload && !metadata.userId && !metadata.patientId) {
      throw new BadRequestException('Either userId or patientId is required.');
    }

    const ext = fileExtension.toLowerCase();
    if (!this.ALLOWED_EXTENSIONS.includes(ext)) {
      throw new BadRequestException(`File type ${ext} is not allowed.`);
    }

    const isZip = ext === 'zip';
    const maxFileSize = (isZip ? 500 : 50) * 1024 * 1024;
    // `fileSize` is the whole multipart request (fields included) → small margin;
    // the exact file size is enforced while streaming below.
    if (fileSize > maxFileSize + 1024 * 1024) {
      throw new BadRequestException(
        `File size exceeds maximum limit of ${isZip ? '500MB' : '50MB'}.`,
      );
    }

    if (metadata.userId) {
      const userExists = await this.userRepository.findOneById(metadata.userId);
      if (!userExists) {
        throw new BadRequestException(
          `User with ID ${metadata.userId} does not exist.`,
        );
      }
    }

    const uniqueId = crypto.randomUUID();
    const storagePath = `medoc/${uniqueId}`;

    // ── Step 1: encrypt the incoming stream, collecting ciphertext + hash ───
    const dataKey = this.fileEncryptionService.createDataKey();
    const chunkStream = this.fileEncryptionService.createChunkEncryptionStream(
      DATA_KEY_TAG,
      dataKey.key,
    );
    const hashCtx = crypto.createHash('sha256');
    let firstBytes: Buffer = Buffer.alloc(0);

    // Tee: hash + count the plaintext bytes as they flow into the encrypt
    // transform, and stop as soon as the file is over the size limit (the
    // client-declared length can't be trusted).
    let receivedBytes = 0;
    fileStream.on('data', (chunk: Buffer) => {
      receivedBytes += chunk.length;
      if (receivedBytes > maxFileSize) {
        fileStream.destroy(
          new BadRequestException(`File size exceeds maximum limit of ${isZip ? '500MB' : '50MB'}.`),
        );
        return;
      }
      if (firstBytes.length < 4) {
        firstBytes = Buffer.concat([
          firstBytes,
          chunk.subarray(0, 4 - firstBytes.length),
        ]);
      }
      hashCtx.update(chunk);
    });

    // Pipe file into chunk stream — and forward errors (client disconnect,
    // size limit…) so the upload fails instead of hanging or saving a
    // truncated file. `.pipe()` alone does not propagate errors.
    fileStream.on('error', (err) => chunkStream.destroy(err));
    fileStream.pipe(chunkStream);

    // ── Step 2: stream ciphertext directly to storage ──────────────────────
    let uploadedEnc = false;
    let uploadedManifest = false;
    let manifestReceived: any = null;

    chunkStream.on('manifest-ready', (manifest) => {
      manifestReceived = manifest;
    });

    try {
      // This waits for the stream to fully encrypt and upload to SeaweedFS
      const stored = await this.storageService.uploadExactStream(
        'medoc',
        `${storagePath}.enc`,
        chunkStream,
        'application/octet-stream',
      );
      uploadedEnc = true;

      // Everything the client sent was encrypted and stored, nothing more or less
      if (manifestReceived) {
        const expectedCipher = (manifestReceived.chunks ?? []).reduce(
          (a: number, c: any) => a + c.ciphertextLength,
          0,
        );
        if (manifestReceived.originalSize !== receivedBytes || expectedCipher !== stored.bytes) {
          throw new Error(
            `Upload integrity check failed (received ${receivedBytes} B, encrypted ${manifestReceived.originalSize} B, stored ${stored.bytes}/${expectedCipher} B)`,
          );
        }
      }
      if (receivedBytes === 0) throw new BadRequestException('The file is empty.');

      const fileHash = hashCtx.digest('hex');

      if (isZip) {
        if (
          firstBytes.length < 4 ||
          firstBytes.readUInt32BE(0) !== 0x504b0304
        ) {
          throw new BadRequestException('Invalid ZIP file format.');
        }
      }

      if (!manifestReceived) {
        throw new Error(
          'ChunkEncryptionStream did not emit manifest-ready — possible empty file',
        );
      }

      // ── Step 3: duplicate check (after upload, using the final hash) ────────
      const existingDoc =
        await this.documentRepository.findDocumentByHash(fileHash);
      if (existingDoc) {
        throw new ConflictException(
          `Document with this hash already exists (ID: ${existingDoc.id})`,
        );
      }

      // ── Step 4: encrypt + upload manifest ──────────────────────────────────
      const {
        encrypted: encManifest,
        iv: manifestIv,
        tag: manifestTag,
      } = this.fileEncryptionService.encryptManifest(
        manifestReceived,
        DATA_KEY_TAG,
        dataKey.key,
      );

      await this.storageService.uploadExactBuffer(
        'medoc',
        `${storagePath}.manifest.enc`,
        encManifest,
        'application/octet-stream',
      );
      uploadedManifest = true;

      // ── Step 5: DB row — only written after BOTH uploads succeed ───────────
      // Generate a public token if the document is PUBLIC
      const isPublicDoc =
        (metadata.securityLevel || security_level.PRIVATE) ===
        security_level.PUBLIC;
      const publicToken = isPublicDoc ? crypto.randomUUID() : null;
      const publicTokenCreatedAt = isPublicDoc ? new Date() : null;

      const document = await this.documentRepository.createDocument({
        userId: metadata.userId || null,
        patientId: metadata.patientId || null,
        branchId: metadata.branchId || null,
        uploaderId: metadata.uploaderId,
        uploaderType: metadata.uploaderType as uploader_type,
        documentType: metadata.documentType,
        title: metadata.title,
        fileUrl: '',
        storagePath,
        formatVersion: 2,
        manifestIv,
        manifestTag,
        manifestKeyVersion: DATA_KEY_TAG,
        dataKey: dataKey.stored,
        fileHash,
        fileSize: receivedBytes, // the real size, not the multipart Content-Length
        fileExtension: ext,
        description: metadata.description || null,
        securityLevel: metadata.securityLevel || security_level.PRIVATE,
        documentDate: new Date(metadata.documentDate),
        tags: metadata.tags || [],
        publicToken,
        publicTokenCreatedAt,
        visitId: metadata.visitId || null,
      });

      // ── Step 6: auto-grant permissions ─────────────────────────────────────
      // Skip for CLINIC uploads with no uploaderId (e.g. DICOM archives).
      // Access is controlled via the branch-staff fallback in DocumentAccessGuard.
      try {
        if (metadata.uploaderId) {
          const permissionExpiry = new Date(
            Date.now() + 365 * 24 * 60 * 60 * 1000,
          );
          await this.documentPermissionService.grantPermission({
            documentId: document.id,
            granteeId: metadata.uploaderId,
            granteeType: metadata.uploaderType as uploader_type,
            permission: permission_type.VIEW,
            expiresAt: permissionExpiry.toISOString(),
            grantedById: metadata.uploaderId,
            patientId: metadata.patientId || null,
            purpose: 'Auto-granted on document upload',
            allowedActions: ['VIEW', 'DOWNLOAD', 'EDIT'],
          });

          if (metadata.userId && metadata.userId !== metadata.uploaderId) {
            await this.documentPermissionService.grantPermission({
              documentId: document.id,
              granteeId: metadata.userId,
              granteeType: uploader_type.USER,
              permission: permission_type.VIEW,
              expiresAt: permissionExpiry.toISOString(),
              grantedById: metadata.uploaderId,
              patientId: metadata.patientId || null,
              purpose: 'Auto-granted to patient on document upload',
              allowedActions: ['VIEW', 'DOWNLOAD'],
            });
          }
        }
      } catch (error: any) {
        this.logger.error(
          `Failed to auto-grant permissions for document ${document.id}: ${error.message}`,
        );
      }

      // Emit real-time event AFTER successful save + permission grants
      this.patientsGateway?.emitPatientEvent('patient:document_uploaded', {
        patientId: metadata.patientId,
        documentId: document.id,
        branchId: metadata.branchId,
        actorUserId: metadata.uploaderId,
      });

      return document;
    } catch (e) {
      if (uploadedEnc) {
        try {
          await this.storageService.deleteExactFile(
            'medoc',
            `${storagePath}.enc`,
          );
        } catch (err) {
          this.logger.error(
            'Failed to cleanup orphaned .enc file: ' + err.message,
          );
        }
      }
      if (uploadedManifest) {
        try {
          await this.storageService.deleteExactFile(
            'medoc',
            `${storagePath}.manifest.enc`,
          );
        } catch (err) {
          this.logger.error(
            'Failed to cleanup orphaned manifest file: ' + err.message,
          );
        }
      }
      throw e;
    }
  }

  /** Remove both stored objects of a chunked document (best effort). */
  private async removeStoredObjects(storagePath: string) {
    for (const suffix of ['.enc', '.manifest.enc']) {
      await this.storageService
        .deleteExactFile('medoc', `${storagePath}${suffix}`)
        .catch((err) => this.logger.error(`Failed to clean up ${storagePath}${suffix}: ${err.message}`));
    }
  }

  /**
   * Helper to safely format Content-Disposition header with RFC 5987 / RFC 6266 UTF-8 encoding.
   * Prevents ERR_INVALID_CHAR when title contains non-ASCII characters (e.g. Arabic, accents).
   */
  private createContentDispositionHeader(
    title: string | undefined | null,
    fileExtension: string | undefined | null,
    disposition = 'attachment',
  ): string {
    const ext = (fileExtension || 'bin').replace(/^\./, '');
    const rawName = title ? `${title}.${ext}` : `document.${ext}`;

    // Clean safe ASCII fallback filename for older HTTP clients
    const safeAsciiFilename = rawName
      .replace(/[^\x20-\x7E]/g, '_')
      .replace(/["\\]/g, '_');

    // RFC 5987 / RFC 6266 UTF-8 encoding for full unicode/Arabic filename support
    const encodedFilename = encodeURIComponent(rawName)
      .replace(
        /['()]/g,
        (c) => `%${c.charCodeAt(0).toString(16).toUpperCase()}`,
      )
      .replace(/\*/g, '%2A');

    return `${disposition}; filename="${safeAsciiFilename}"; filename*=UTF-8''${encodedFilename}`;
  }

  /**
   * Download and decrypt a stored document.
   * For v2 chunked documents, delegates to streamDocumentRange (same decrypt path).
   * For v1 documents, decrypts the whole blob and serves it as an attachment.
   */
  async downloadDecryptedDocument(
    documentId: string,
    res: any,
    requestingUserId?: string,
  ): Promise<StreamableFile> {
    const document = await this.getDocumentByIdWithCrypto(documentId);

    // ── v2 chunked documents ───────────────────────────────────────────────
    // fileUrl is '' for v2; use the chunked streaming path instead.
    if (document.formatVersion === 2 || !document.fileUrl) {
      if (
        !document.storagePath ||
        !document.manifestIv ||
        !document.manifestTag
      ) {
        throw new BadRequestException(
          'Document is missing required v2 storage fields',
        );
      }
      const disposition = this.createContentDispositionHeader(
        document.title,
        document.fileExtension,
      );

      // PDFs get the same per-user watermark as v1 downloads: buffer the
      // decrypted chunks, stamp, then send. Other types keep streaming.
      if (String(document.fileExtension).toLowerCase() === 'pdf' && requestingUserId) {
        const chunks: Buffer[] = [];
        const collector = {
          status: () => collector,
          set: () => collector,
          write: (b: Buffer) => { chunks.push(Buffer.from(b)); return true; },
          send: (b: Buffer) => { chunks.push(Buffer.from(b)); },
          end: () => undefined,
        };
        await this.streamDocumentRange(documentId, undefined, collector);
        const stamped = await this.applyPdfWatermark(Buffer.concat(chunks), requestingUserId);
        res.set({
          'Content-Type': 'application/pdf',
          'Content-Disposition': disposition,
          'Content-Length': stamped.length,
        });
        return new StreamableFile(stamped);
      }

      res.set({ 'Content-Disposition': disposition });
      await this.streamDocumentRange(documentId, undefined, res);
      return;
    }

    // ── v1 legacy documents ────────────────────────────────────────────────
    let encryptedBuffer: Buffer;
    const fileUrl = document.fileUrl;
    const isHttpUrl = /^https?:\/\//i.test(fileUrl);

    if (isHttpUrl) {
      // Backward compatibility: older docs might still store a public URL.
      const response = await axios.get(fileUrl, {
        responseType: 'arraybuffer',
      });
      encryptedBuffer = Buffer.from(response.data);
    } else {
      // Documents stored in Supabase `medoc` bucket (object key stored in DB).
      encryptedBuffer = await this.storageService.downloadFile(
        'medoc',
        fileUrl,
      );
    }

    if (!document.encryptionMetadata) {
      // File not encrypted, serve as-is
      const mimeType = this.getMimeType(document.fileExtension);
      res.set({
        'Content-Type': mimeType,
        'Content-Disposition': this.createContentDispositionHeader(
          document.title,
          document.fileExtension,
        ),
      });
      return new StreamableFile(encryptedBuffer);
    }

    // Decrypt the file
    try {
      const metadata =
        typeof document.encryptionMetadata === 'string'
          ? JSON.parse(document.encryptionMetadata)
          : document.encryptionMetadata;
      let decryptedBuffer = this.fileEncryptionService.decryptBuffer(
        encryptedBuffer,
        metadata as any,
      );

      const mimeType =
        metadata.mimeType || this.getMimeType(document.fileExtension);

      // Apply watermark to PDF files with the requesting user's name
      if (document.fileExtension === 'pdf' && requestingUserId) {
        decryptedBuffer = await this.applyPdfWatermark(
          decryptedBuffer,
          requestingUserId,
        );
      }

      res.set({
        'Content-Type': mimeType,
        'Content-Disposition': this.createContentDispositionHeader(
          document.title,
          document.fileExtension,
        ),
        'Content-Length': decryptedBuffer.length,
      });
      return new StreamableFile(decryptedBuffer);
    } catch (error: any) {
      throw new BadRequestException(
        `Failed to decrypt document: ${error.message}`,
      );
    }
  }

  // ─── Range Streaming (v2 chunked format) ───────────────────────────────────

  private async loadAndDecryptManifest(doc: MedicalDocumentEntity) {
    if (!doc.storagePath || !doc.manifestIv || !doc.manifestTag) {
      throw new Error(`Document ${doc.id} is missing manifest fields`);
    }
    const encManifest = await this.storageService.downloadFile(
      'medoc',
      `${doc.storagePath}.manifest.enc`,
    );
    // Use the key stored at upload time: the file's own data key ('dek'), or a
    // master key version.
    if (doc.manifestKeyVersion) {
      return this.fileEncryptionService.decryptManifest(
        encManifest,
        doc.manifestIv,
        doc.manifestTag,
        doc.manifestKeyVersion,
        this.fileKeyFor(doc, doc.manifestKeyVersion),
      );
    }
    // Records older than the column don't say which master key was used (it
    // was whichever was active at upload). Try each loaded key — AES-GCM
    // authentication guarantees only the right one succeeds — then record it.
    const candidates = this.fileEncryptionService.getLoadedKeyVersions();
    for (const version of candidates) {
      try {
        const manifest = this.fileEncryptionService.decryptManifest(
          encManifest,
          doc.manifestIv,
          doc.manifestTag,
          version,
        );
        await this.documentRepository
          .setManifestKeyVersionIfUnset(doc.id, version)
          .catch((e) => this.logger.warn(`Could not record key version of ${doc.id}: ${e.message}`));
        doc.manifestKeyVersion = version;
        return manifest;
      } catch {
        /* not this key */
      }
    }
    throw new Error(
      `Document ${doc.id}: no loaded encryption key (${candidates.join(', ')}) opens this file`,
    );
  }

  /** Key for a v2 file: its data key when tagged 'dek', else the master key of that version. */
  private fileKeyFor(doc: MedicalDocumentEntity, keyVersionTag: string): Buffer {
    if (keyVersionTag === DATA_KEY_TAG) {
      if (!doc.dataKey) throw new Error(`Document ${doc.id} has no data key`);
      return this.fileEncryptionService.dataKeyFromStored(doc.dataKey);
    }
    return this.fileEncryptionService.getKeyByVersionTag(keyVersionTag);
  }

  /**
   * Helper to parse the HTTP Range header.
   */
  private parseRangeHeader(rangeHeader: string | undefined, totalSize: number) {
    if (!rangeHeader) {
      return { start: 0, end: totalSize - 1 };
    }
    const match = /bytes=(\d*)-(\d*)/.exec(rangeHeader);
    const start = match?.[1] ? parseInt(match[1], 10) : 0;
    const end = match?.[2] ? parseInt(match[2], 10) : totalSize - 1;
    return { start, end: Math.min(end, totalSize - 1) };
  }

  /**
   * Streams a document with HTTP Range support (206 Partial Content).
   * For v1 documents, it decrypts the whole file into RAM, serves the response,
   * and triggers a background migration to v2.
   * For v2 documents, it fetches and decrypts only the chunks overlapping the requested byte range.
   */
  async streamDocumentRange(
    documentId: string,
    rangeHeader: string | undefined,
    res: any,
  ): Promise<void> {
    const doc = await this.getDocumentByIdWithCrypto(documentId);

    if (doc.formatVersion !== 2) {
      // Legacy v1 path. We must decrypt the whole thing to serve ANY range.
      let encryptedBuffer: Buffer;
      if (/^https?:\/\//i.test(doc.fileUrl)) {
        const response = await axios.get(doc.fileUrl, {
          responseType: 'arraybuffer',
        });
        encryptedBuffer = Buffer.from(response.data);
      } else {
        encryptedBuffer = await this.storageService.downloadFile(
          'medoc',
          doc.fileUrl,
        );
      }

      const metadata =
        typeof doc.encryptionMetadata === 'string'
          ? JSON.parse(doc.encryptionMetadata)
          : doc.encryptionMetadata;
      const decryptedBuffer = this.fileEncryptionService.decryptBuffer(
        encryptedBuffer,
        metadata,
      );

      const mimeType = metadata.mimeType || this.getMimeType(doc.fileExtension);
      const totalSize = decryptedBuffer.length;
      const { start, end } = this.parseRangeHeader(rangeHeader, totalSize);

      res.status(206);
      res.set({
        'Content-Type': mimeType,
        'Content-Range': `bytes ${start}-${end}/${totalSize}`,
        'Accept-Ranges': 'bytes',
        'Content-Length': end - start + 1,
      });
      res.send(decryptedBuffer.subarray(start, end + 1));

      // Trigger background migration
      this.migrateToChunkedAsync(doc, decryptedBuffer).catch((err) =>
        this.logger.error(
          `Background migration failed for ${doc.id}: ${err.message}`,
        ),
      );
      return;
    }

    // v2 chunked path
    const manifest = await this.loadAndDecryptManifest(doc);
    const baseIv = Buffer.from(manifest.baseIv, 'base64');

    const key = this.fileKeyFor(doc, manifest.keyVersionTag);

    const totalSize = manifest.originalSize;
    const { start, end } = this.parseRangeHeader(rangeHeader, totalSize);

    const firstChunk = Math.floor(start / manifest.chunkSize);
    const lastChunk = Math.floor(end / manifest.chunkSize);

    const mimeType = this.getMimeType(doc.fileExtension);
    res.status(206);
    res.set({
      'Content-Type': mimeType,
      'Content-Range': `bytes ${start}-${end}/${totalSize}`,
      'Accept-Ranges': 'bytes',
      'Content-Length': end - start + 1,
    });

    // ── Parallel chunk fetch with ordered streaming ────────────────────────
    // Fetches up to 8 encrypted chunks simultaneously from SeaweedFS,
    // then decrypts and streams them in order. Eliminates sequential round-trip
    // latency which caused timeouts on large DICOM files.
    const CONCURRENCY = 8;
    const chunkIndices = [];
    for (let i = firstChunk; i <= lastChunk; i++) {
      chunkIndices.push(i);
    }

    for (let batch = 0; batch < chunkIndices.length; batch += CONCURRENCY) {
      const batchIndices = chunkIndices.slice(batch, batch + CONCURRENCY);

      // Fetch all chunks in this batch in parallel
      const batchResults = await Promise.all(
        batchIndices.map(async (i) => {
          const meta = manifest.chunks[i];
          const ciphertext = await this.storageService.downloadFileRange(
            'medoc',
            `${doc.storagePath}.enc`,
            meta.ciphertextOffset,
            meta.ciphertextOffset + meta.ciphertextLength - 1,
          );
          const plainChunk =
            await this.fileEncryptionService.decryptChunkAtAsync(
              ciphertext,
              meta,
              baseIv,
              key,
            );
          return { i, plainChunk };
        }),
      );

      // Write in order (Promise.all preserves order)
      for (const { i, plainChunk } of batchResults) {
        const chunkStart = i * manifest.chunkSize;
        const sliceStart = i === firstChunk ? start - chunkStart : 0;
        const sliceEnd =
          i === lastChunk ? end - chunkStart + 1 : plainChunk.length;
        res.write(plainChunk.subarray(sliceStart, sliceEnd));
      }
    }

    res.end();
  }

  /**
   * Background migration: Re-encrypts a v1 file into v2 chunks.
   */
  private async migrateToChunkedAsync(
    doc: MedicalDocumentEntity,
    plaintext: Buffer,
  ) {
    const uniqueId = crypto.randomUUID();
    const storagePath = `medoc/${uniqueId}`;
    const dataKey = this.fileEncryptionService.createDataKey();

    const { ciphertext, manifest } =
      this.fileEncryptionService.encryptBufferChunkedWithKey(plaintext, dataKey.key);

    const {
      encrypted: encManifest,
      iv: manifestIv,
      tag: manifestTag,
    } = this.fileEncryptionService.encryptManifest(manifest, DATA_KEY_TAG, dataKey.key);

    await this.storageService.uploadExactBuffer(
      'medoc',
      `${storagePath}.enc`,
      ciphertext,
      'application/octet-stream',
    );

    await this.storageService.uploadExactBuffer(
      'medoc',
      `${storagePath}.manifest.enc`,
      encManifest,
      'application/octet-stream',
    );

    // TODO(DICOM): Address migration crash gap
    // If the process crashes after the above uploads but before updateFormatVersion completes,
    // we leak a stray .enc and .manifest.enc in Supabase with no DB row pointing to it.
    // This requires a transaction-like cleanup or a sync job to find orphaned storage objects.

    // Optimistic lock on formatVersion = 1
    const affected = await this.documentRepository.updateFormatVersion(
      doc.id,
      1,
      {
        formatVersion: 2,
        storagePath,
        manifestIv,
        manifestTag,
        manifestKeyVersion: DATA_KEY_TAG,
        dataKey: dataKey.stored,
        v1MigratedAt: new Date(),
      },
    );

    if (affected === 0) {
      this.logger.warn(
        `Migration aborted for ${doc.id} - concurrently migrated`,
      );
    } else {
      this.logger.log(`Successfully migrated ${doc.id} to chunked v2 format`);
    }
  }

  async uploadDocument(
    createDto: CreateMedicalDocumentDto,
  ): Promise<MedicalDocumentEntity> {
    // Validate file extension
    const ext = createDto.fileExtension.toLowerCase();
    if (!this.ALLOWED_EXTENSIONS.includes(ext)) {
      throw new BadRequestException(
        `File type ${ext} is not allowed. Allowed types: ${this.ALLOWED_EXTENSIONS.join(', ')}`,
      );
    }

    // Validate file size and ZIP limits
    const isZip = ext === 'zip';
    const maxFileSize = (isZip ? 500 : 50) * 1024 * 1024;
    if (createDto.fileSize > maxFileSize) {
      throw new BadRequestException(
        `File size exceeds maximum limit of ${isZip ? '500MB' : '50MB'}. Received: ${(createDto.fileSize / 1024 / 1024).toFixed(2)}MB`,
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

    // A client must never make the server read (and register) a file from its
    // own disk: local paths / file URLs / traversal are refused. Real uploads
    // go through upload-stream (encrypted on the fly into storage).
    if (
      createDto.fileUrl &&
      (/^(\/|\\|[a-zA-Z]:|file:)/.test(createDto.fileUrl) || createDto.fileUrl.includes('..'))
    ) {
      throw new BadRequestException('Local file paths are not accepted. Upload the file instead.');
    }

    // Create document (metadata only — the file itself is referenced by URL)
    const document = await this.documentRepository.createDocument({
      ...createDto,
      fileUrl: createDto.fileUrl,
      encryptionMetadata: null,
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

  async getDocumentByIdWithCrypto(
    documentId: string,
  ): Promise<MedicalDocumentEntity> {
    const document =
      await this.documentRepository.findDocumentByIdWithCrypto(documentId);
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

  async getMyDocuments(
    patientId?: string,
    userId?: string,
    page: number = 1,
    limit: number = 50,
    branchId?: string,
  ): Promise<{ data: MedicalDocumentEntity[]; total: number }> {
    return this.documentRepository.findDocumentsByPatientOrUser(
      patientId || '',
      userId,
      page,
      limit,
      branchId,
      undefined,
      false,
    );
  }

  async getPatientDocuments(
    patientId: string,
    page: number = 1,
    limit: number = 10,
    branchId?: string,
    visitId?: string,
  ): Promise<{ data: MedicalDocumentEntity[]; total: number }> {
    if (!patientId) {
      throw new BadRequestException('Patient ID is required');
    }
    return this.documentRepository.findDocumentsByPatientOrUser(
      patientId,
      undefined,
      page,
      limit,
      branchId,
      visitId,
    );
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
    if (
      (!searchTerm || searchTerm.trim().length === 0) &&
      !documentType &&
      !securityLevel
    ) {
      throw new BadRequestException(
        'Search term, document type, or security level is required',
      );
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
      throw new ForbiddenException(
        'You do not have permission to update this document',
      );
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

  /**
   * The patient (or a family member with MANAGE) may delete what the patient side added
   * (their uploads, a family member's uploads) — never a result or document a doctor or a
   * facility added to their record.
   */
  private async patientSideMayDelete(
    document: { patientId?: string | null; userId?: string | null; uploaderId?: string | null },
    userId: string,
  ): Promise<boolean> {
    const patientId = document.patientId;
    if (!patientId) return document.userId === userId && document.uploaderId === document.userId;
    const sideSql = `SELECT 1 FROM patient p WHERE p.id = $1 AND p.user_id = $2
       UNION ALL
       SELECT 1 FROM family_link fl WHERE fl.patient_id = $1 AND fl.grantee_user_id = $2
          AND fl.status = 'ACTIVE' AND fl.permission = ANY($3::text[])
       LIMIT 1`;
    const q = (uid: string | null | undefined, perms: string[]) =>
      uid ? this.dataSource.query(sideSql, [patientId, uid, perms]) : Promise.resolve([]);
    const [callerSide, uploaderSide] = await Promise.all([
      q(userId, ['MANAGE']),
      q(document.uploaderId, ['VIEW', 'BOOK', 'MANAGE']),
    ]);
    return callerSide.length > 0 && uploaderSide.length > 0;
  }

  async archiveDocument(
    documentId: string,
    userId: string,
  ): Promise<MedicalDocumentEntity> {
    const document = await this.getDocumentById(documentId);

    if (document.uploaderId !== userId && !(await this.patientSideMayDelete(document, userId))) {
      throw new ForbiddenException({
        code: 'DOCUMENT_DELETE_NOT_ALLOWED',
        message: 'Only the person or facility that added this document can delete it',
      });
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

  async getDocumentsByAppointment(
    appointmentId: string,
  ): Promise<MedicalDocumentEntity[]> {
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

    return this.documentRepository.findDocumentsByTags(
      userId,
      tags,
      page,
      limit,
    );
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
      dcm: 'application/dicom',
      zip: 'application/zip',
      tiff: 'image/tiff',
      tif: 'image/tiff',
    };
    return mimeTypes[extension.toLowerCase()] || 'application/octet-stream';
  }

  /**
   * The decrypted bytes of a stored document, for server-side use (photos
   * printed in a PDF). No access check here: the caller has already checked
   * access to what the document is attached to. No watermark.
   */
  async decryptedBytes(documentId: string): Promise<{ buffer: Buffer; mimeType: string; title: string; fileExtension: string }> {
    const document = await this.getDocumentByIdWithCrypto(documentId);
    const ext = String(document.fileExtension || '').toLowerCase();
    let buffer: Buffer;
    if (document.formatVersion === 2 || !document.fileUrl) {
      const chunks: Buffer[] = [];
      const collector = {
        status: () => collector,
        set: () => collector,
        write: (b: Buffer) => { chunks.push(Buffer.from(b)); return true; },
        send: (b: Buffer) => { chunks.push(Buffer.from(b)); },
        end: () => undefined,
      };
      await this.streamDocumentRange(documentId, undefined, collector);
      buffer = Buffer.concat(chunks);
    } else {
      const raw = /^https?:\/\//i.test(document.fileUrl)
        ? Buffer.from((await axios.get(document.fileUrl, { responseType: 'arraybuffer' })).data)
        : await this.storageService.downloadFile('medoc', document.fileUrl);
      const metadata = typeof document.encryptionMetadata === 'string' ? JSON.parse(document.encryptionMetadata) : document.encryptionMetadata;
      buffer = metadata ? this.fileEncryptionService.decryptBuffer(raw, metadata as any) : raw;
    }
    return { buffer, mimeType: this.getMimeType(ext), title: document.title, fileExtension: ext };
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
    const document = await this.getDocumentByIdWithCrypto(documentId);

    if (!document.encryptionMetadata) {
      return;
    }

    try {
      const metadata =
        typeof document.encryptionMetadata === 'string'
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
      throw new ForbiddenException(
        'You do not have permission to delete this document',
      );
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

      const timestamp = new Date()
        .toISOString()
        .replace('T', ' ')
        .substring(0, 19);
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
      this.logger.warn(
        `Failed to apply watermark, returning original PDF: ${error.message}`,
      );
      // Return original buffer if watermarking fails (e.g., encrypted/malformed PDF)
      return pdfBuffer;
    }
  }

  // ─────────────────────────────────────────────────────────────────────────────
  // PUBLIC DOCUMENT ACCESS (no authentication required)
  // ─────────────────────────────────────────────────────────────────────────────

  /**
   * Returns safe, non-sensitive metadata for a PUBLIC document identified by its
   * public token. This is called by the unauthenticated shareable page.
   */
  async findByPublicToken(token: string): Promise<{
    id: string;
    title: string;
    documentType: string;
    description: string | null;
    documentDate: Date;
    fileExtension: string;
    fileSize: number;
    uploaderType: string;
    createdAt: Date;
    report: Awaited<ReturnType<MedicalDocumentRepository['findSignedReportForDocument']>>;
  }> {
    const doc = await this.documentRepository.findDocumentByPublicToken(token);

    if (!doc) {
      throw new NotFoundException(
        'Document not found or no longer publicly available.',
      );
    }

    return {
      id: doc.id,
      title: doc.title,
      documentType: doc.documentType,
      description: doc.description,
      documentDate: doc.documentDate,
      fileExtension: doc.fileExtension,
      fileSize: doc.fileSize,
      uploaderType: doc.uploaderType,
      createdAt: doc.createdAt,
      // the signed report that goes with these images (if any)
      report: await this.documentRepository.findSignedReportForDocument(doc.id),
    };
  }

  /**
   * Decrypts and streams a PUBLIC document identified by its public token.
   * No authentication is required — the token is the access control.
   */
  async streamPublicDocument(
    token: string,
    rangeHeader: string | undefined,
    res: any,
  ): Promise<void> {
    const doc = await this.documentRepository.findDocumentByPublicToken(token);

    if (!doc) {
      throw new NotFoundException(
        'Document not found or no longer publicly available.',
      );
    }

    // Re-use the existing authenticated streaming path (no watermark for public docs)
    return this.streamDocumentRange(doc.id, rangeHeader, res);
  }
}
