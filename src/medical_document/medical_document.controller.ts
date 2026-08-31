import {
  Controller,
  Post,
  Get,
  Patch,
  Delete,
  Body,
  Param,
  Query,
  UseGuards,
  UseInterceptors,
  BadRequestException,
  ParseIntPipe,
  DefaultValuePipe,
  Res,
  Req,
  UploadedFile,
  StreamableFile,
  Headers,
} from '@nestjs/common';
import { Request, Response } from 'express';
import { Public } from 'src/common/decorators/public.decorator';
import { FileInterceptor } from '@nestjs/platform-express';
import { MedicalDocumentService } from './medical_document.service';
import { CreateMedicalDocumentDto } from './dto/create-medical_document.dto';
import { UpdateMedicalDocumentDto } from './dto/update-medical_document.dto';
import { MedicalDocumentEntity } from './entity/medical_document.entity';
import { security_level } from 'src/common/enum/all.enum';
import {
  Action,
  DocumentAccessGuard,
} from 'src/document_permission/guards/document-access.guard';
import { AuditInterceptor } from 'src/document_permission/interceptors/audit.interceptor';
import { AuthGuard } from 'src/auth/auth.guard';

@Controller('medical-documents')
@UseGuards(AuthGuard)
export class MedicalDocumentController {
  constructor(private readonly documentService: MedicalDocumentService) {}

  @Post('upload')
  async uploadDocument(
    @Body() createDto: CreateMedicalDocumentDto,
  ): Promise<MedicalDocumentEntity> {
    // Validate documentDate
    if (!createDto.documentDate) {
      throw new BadRequestException('Document date is required');
    }

    return this.documentService.uploadDocument(createDto);
  }

  /**
   * Upload a file locally with encryption.
   * Accepts multipart/form-data with a single file field plus metadata fields.
   * TODO: Replace local storage with S3 when ready.
   */
  @Post('upload-file')
  @UseInterceptors(FileInterceptor('file'))
  async uploadFile(
    @UploadedFile() file: Express.Multer.File,
    @Body('userId') userId: string,
    @Body('patientId') patientId: string,
    @Body('branchId') branchId: string,
    @Body('visitId') visitId: string,
    @Body('uploaderId') uploaderId: string,
    @Body('uploaderType') uploaderType: string,
    @Body('documentType') documentType: string,
    @Body('title') title: string,
    @Body('description') description?: string,
    @Body('securityLevel') securityLevel?: string,
    @Body('documentDate') documentDate?: string,
    @Body('tags') tags?: string,
  ): Promise<MedicalDocumentEntity> {
    if (!file) {
      throw new BadRequestException('File is required');
    }
    if (
      !uploaderId ||
      !uploaderType ||
      !documentType ||
      !title ||
      !documentDate
    ) {
      throw new BadRequestException(
        'uploaderId, uploaderType, documentType, title, and documentDate are required',
      );
    }
    if (!userId && !patientId) {
      throw new BadRequestException('Either userId or patientId is required');
    }

    const parsedTags = tags ? JSON.parse(tags) : undefined;

    return this.documentService.uploadFileLocally(file, {
      userId: userId || undefined,
      patientId: patientId || undefined,
      branchId: branchId || undefined,
      uploaderId,
      uploaderType,
      documentType,
      title,
      description,
      securityLevel:
        (securityLevel as security_level) || security_level.PRIVATE,
      documentDate: documentDate || new Date().toISOString(),
      tags: parsedTags,
      visitId,
    });
  }

  /**
   * Upload a file streaming to Supabase and chunking on the fly.
   *
   * NOTE: This endpoint is ordering-independent — it collects all multipart
   * fields AND buffers the file bytes via a PassThrough, then only calls the
   * service once all parts have been parsed (on 'close'). This avoids the
   * classic busboy pitfall where the 'file' event fires before 'field' events.
   */
  @Post('upload-stream')
  async uploadFileStream(@Req() req: any): Promise<MedicalDocumentEntity> {
    const Busboy = require('busboy');
    const { PassThrough } = require('stream');

    return new Promise((resolve, reject) => {
      const bb = Busboy({ headers: req.headers });
      const metadata: any = {};

      // PassThrough acts as a buffer: the file bytes flow into it immediately
      // even before we know the metadata, then we drain it after 'close'.
      let fileUploadPromise: Promise<MedicalDocumentEntity> | null = null;

      bb.on('field', (name: string, val: string) => {
        if (name === 'tags' && val) {
          try {
            metadata[name] = JSON.parse(val);
          } catch {
            metadata[name] = val;
          }
        } else {
          metadata[name] = val;
        }
      });

      bb.on('file', (name: string, file: any, info: any) => {
        if (name !== 'file') {
          // Drain any unexpected file fields so busboy doesn't stall
          file.resume();
          return;
        }

        // In streaming uploads, the file MUST be appended last in FormData
        // so that metadata fields are populated before the file stream starts.
        if (!metadata.uploaderId || (!metadata.userId && !metadata.patientId)) {
          file.resume(); // drain to prevent stall
          return reject(
            new BadRequestException(
              'Metadata (uploaderId, userId/patientId) must be sent before the file in FormData',
            ),
          );
        }

        try {
          const { filename } = info;
          // Safely extract the extension — filename may be a raw blob name or empty
          const parts = (filename || '').split('.');
          const fileExtension =
            parts.length > 1 ? parts.pop()!.toLowerCase() : '';

          const ALLOWED = [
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
          if (!ALLOWED.includes(fileExtension)) {
            file.resume(); // drain stream to prevent backpressure/stall
            return reject(
              new BadRequestException(
                `File type "${fileExtension || 'unknown'}" is not allowed. Accepted: ${ALLOWED.join(', ')}`,
              ),
            );
          }

          const estimatedSize = req.headers['content-length']
            ? parseInt(req.headers['content-length'], 10)
            : 0;

          metadata.securityLevel =
            metadata.securityLevel || security_level.PRIVATE;

          // Start processing the stream IMMEDIATELY to prevent backpressure deadlock
          fileUploadPromise = this.documentService.uploadFileStreamed(
            file,
            estimatedSize,
            fileExtension,
            metadata,
          );
        } catch (err) {
          file.resume();
          reject(err);
        }
      });

      bb.on('close', () => {
        if (!fileUploadPromise) {
          return reject(new BadRequestException('No file provided in stream'));
        }

        fileUploadPromise.then(resolve).catch(reject);
      });

      bb.on('error', (err: any) => reject(err));

      req.on('error', (err: any) => {
        req.unpipe(bb);
        reject(err);
      });

      req.pipe(bb);
    });
  }

  // ─── Unauthenticated public-document endpoints ────────────────────────────
  // These must be declared BEFORE any `:id`-prefixed routes so NestJS routes
  // the literal path segment 'public' correctly instead of treating it as a UUID.

  /**
   * Returns safe metadata for a PUBLIC document identified by its share token.
   * No authentication required — the token is the access-control mechanism.
   */
  @Public()
  @Get('public/:token/meta')
  async getPublicDocumentMeta(@Param('token') token: string) {
    return this.documentService.findByPublicToken(token);
  }

  /**
   * Streams (decrypts on the fly) a PUBLIC document identified by its share token.
   * No authentication required.
   */
  @Public()
  @Get('public/:token/file')
  async streamPublicDocument(
    @Param('token') token: string,
    @Headers('range') range: string | undefined,
    @Res() res: any,
  ): Promise<void> {
    return this.documentService.streamPublicDocument(token, range, res);
  }

  @Public()
  @Get('test-crypto')
  async testCrypto() {
    const manifest = {
      version: 2,
      chunkSize: 1048576,
      originalSize: 1234,
      chunkCount: 1,
      keyVersionTag: 'v1',
      baseIv: 'test',
      chunks: [],
    };
    const enc = this.documentService['fileEncryptionService'];
    const sup = this.documentService['supabaseService'];

    // Encrypt
    const { encrypted, iv, tag } = enc.encryptManifest(manifest as any, 'v1');

    // Upload
    const objectKey = `medoc/test-crypto-${Date.now()}.manifest.enc`;
    await sup.uploadExactBuffer(
      'medoc',
      objectKey,
      encrypted,
      'application/octet-stream',
    );

    // Download
    const downloaded = await sup.downloadFile('medoc', objectKey);

    // Decrypt
    try {
      const dec = enc.decryptManifest(downloaded, iv, tag, 'v1');
      return { success: true, iv, tag, match: downloaded.equals(encrypted) };
    } catch (e) {
      return {
        success: false,
        error: e.message,
        iv,
        tag,
        match: downloaded.equals(encrypted),
        dlLen: downloaded.length,
        origLen: encrypted.length,
      };
    }
  }

  /**
   * View / stream a decrypted document file in-app (logged as VIEW).
   */
  @Get(':id/view')
  @UseGuards(DocumentAccessGuard)
  @UseInterceptors(AuditInterceptor)
  @Action('VIEW')
  async viewDocument(
    @Param('id') documentId: string,
    @Query('userId') userId: string,
    @Headers('range') range: string | undefined,
    @Res() res: any,
    @Req() req: any,
  ): Promise<void> {
    if (!documentId) {
      throw new BadRequestException('Document ID is required');
    }
    // userId is optional in query — guard already validated JWT authentication.
    // We keep the param for backward-compat but no longer throw if absent.
    return this.documentService.streamDocumentRange(documentId, range, res);
  }

  /**
   * Download / serve a decrypted document file.
   * TODO: Replace with S3 presigned URL when ready.
   */
  @Get(':id/download')
  @UseGuards(DocumentAccessGuard)
  @UseInterceptors(AuditInterceptor)
  @Action('DOWNLOAD')
  async downloadDocument(
    @Param('id') documentId: string,
    @Query('userId') userId: string,
    @Res({ passthrough: true }) res: any,
    @Req() req: any,
  ): Promise<StreamableFile> {
    if (!documentId) {
      throw new BadRequestException('Document ID is required');
    }
    // Use authenticated user's ID for watermark (the doctor who is viewing/downloading)
    // JWT payload stores the user ID in 'sub' field
    const authenticatedUserId = req.user?.sub || req.user?.id || userId;
    return this.documentService.downloadDecryptedDocument(
      documentId,
      res,
      authenticatedUserId,
    );
  }

  @Get(':id')
  @UseGuards(DocumentAccessGuard)
  @UseInterceptors(AuditInterceptor)
  @Action('VIEW')
  async getDocument(
    @Param('id') documentId: string,
    @Query('userId') userId: string,
  ): Promise<MedicalDocumentEntity> {
    if (!documentId) {
      throw new BadRequestException('Document ID is required');
    }
    return this.documentService.getDocumentById(documentId);
  }

  @Get('user/:userId')
  async getUserDocuments(
    @Param('userId') userId: string,
    @Query('page', new DefaultValuePipe(1), ParseIntPipe) page: number,
    @Query('limit', new DefaultValuePipe(10), ParseIntPipe) limit: number,
  ): Promise<{ data: MedicalDocumentEntity[]; total: number }> {
    if (page < 1 || limit < 1) {
      throw new BadRequestException('Page and limit must be positive integers');
    }
    return this.documentService.getUserDocuments(userId, page, limit);
  }

  @Get('patient/:patientId')
  async getPatientDocuments(
    @Param('patientId') patientId: string,
    @Query('branchId') branchId?: string,
    @Query('visitId') visitId?: string,
    @Query('page', new DefaultValuePipe(1), ParseIntPipe) page: number = 1,
    @Query('limit', new DefaultValuePipe(10), ParseIntPipe) limit: number = 10,
  ): Promise<{ data: MedicalDocumentEntity[]; total: number }> {
    if (page < 1 || limit < 1) {
      throw new BadRequestException('Page and limit must be positive integers');
    }
    return this.documentService.getPatientDocuments(
      patientId,
      page,
      limit,
      branchId,
      visitId,
    );
  }

  @Get('user/:userId/search')
  async searchDocuments(
    @Param('userId') userId: string,
    @Query('search') searchTerm: string,
    @Query('documentType') documentType?: string,
    @Query('securityLevel') securityLevel?: security_level,
    @Query('page', new DefaultValuePipe(1), ParseIntPipe) page: number = 1,
    @Query('limit', new DefaultValuePipe(10), ParseIntPipe) limit: number = 10,
  ): Promise<{ data: MedicalDocumentEntity[]; total: number }> {
    if (page < 1 || limit < 1) {
      throw new BadRequestException('Page and limit must be positive integers');
    }
    return this.documentService.searchDocuments(
      userId,
      searchTerm,
      documentType,
      securityLevel,
      page,
      limit,
    );
  }

  @Patch(':id')
  @UseGuards(DocumentAccessGuard)
  @UseInterceptors(AuditInterceptor)
  @Action('EDIT')
  async updateDocumentMetadata(
    @Param('id') documentId: string,
    @Body() updateDto: UpdateMedicalDocumentDto,
    @Query('userId') userId: string,
  ): Promise<MedicalDocumentEntity> {
    if (!userId) {
      throw new BadRequestException('User ID is required');
    }
    return this.documentService.updateDocumentMetadata(
      documentId,
      updateDto,
      userId,
    );
  }

  @Patch(':id/verify')
  @UseGuards(DocumentAccessGuard)
  @UseInterceptors(AuditInterceptor)
  @Action('EDIT')
  async verifyDocument(
    @Param('id') documentId: string,
    @Query('verifiedById') verifiedById: string,
  ): Promise<MedicalDocumentEntity> {
    if (!verifiedById) {
      throw new BadRequestException('Verified by ID is required');
    }
    return this.documentService.verifyDocument(documentId, verifiedById);
  }

  @Delete(':id')
  @UseGuards(DocumentAccessGuard)
  @UseInterceptors(AuditInterceptor)
  @Action('DELETE')
  async archiveDocument(
    @Param('id') documentId: string,
    @Query('userId') userId: string,
    @Req() req: any,
  ): Promise<{ message: string }> {
    // Prefer authenticated user from JWT for security
    const effectiveUserId = req.user?.sub || userId;
    if (!effectiveUserId) {
      throw new BadRequestException('User ID is required');
    }
    await this.documentService.archiveDocument(documentId, effectiveUserId);
    return { message: 'Document archived successfully' };
  }

  @Get('user/:userId/appointment/:appointmentId')
  async getDocumentsByAppointment(
    @Param('appointmentId') appointmentId: string,
  ): Promise<MedicalDocumentEntity[]> {
    return this.documentService.getDocumentsByAppointment(appointmentId);
  }

  @Get('user/:userId/date-range')
  async getDocumentsByDateRange(
    @Param('userId') userId: string,
    @Query('startDate') startDate: string,
    @Query('endDate') endDate: string,
    @Query('page', new DefaultValuePipe(1), ParseIntPipe) page: number = 1,
    @Query('limit', new DefaultValuePipe(10), ParseIntPipe) limit: number = 10,
  ): Promise<{ data: MedicalDocumentEntity[]; total: number }> {
    if (page < 1 || limit < 1) {
      throw new BadRequestException('Page and limit must be positive integers');
    }
    return this.documentService.getDocumentsByDateRange(
      userId,
      new Date(startDate),
      new Date(endDate),
      page,
      limit,
    );
  }

  @Get('user/:userId/tags')
  async getDocumentsByTags(
    @Param('userId') userId: string,
    @Query('tags') tags: string[],
    @Query('page', new DefaultValuePipe(1), ParseIntPipe) page: number = 1,
    @Query('limit', new DefaultValuePipe(10), ParseIntPipe) limit: number = 10,
  ): Promise<{ data: MedicalDocumentEntity[]; total: number }> {
    if (page < 1 || limit < 1) {
      throw new BadRequestException('Page and limit must be positive integers');
    }
    return this.documentService.getDocumentsByTags(userId, tags, page, limit);
  }

  @Get('unverified/list')
  async getUnverifiedDocuments(
    @Query('page', new DefaultValuePipe(1), ParseIntPipe) page: number = 1,
    @Query('limit', new DefaultValuePipe(10), ParseIntPipe) limit: number = 10,
  ): Promise<{ data: MedicalDocumentEntity[]; total: number }> {
    if (page < 1 || limit < 1) {
      throw new BadRequestException('Page and limit must be positive integers');
    }
    return this.documentService.getUnverifiedDocuments(page, limit);
  }

  @Get('user/:userId/count')
  async getUserDocumentCount(
    @Param('userId') userId: string,
  ): Promise<{ count: number }> {
    const count = await this.documentService.getUserDocumentCount(userId);
    return { count };
  }

  @Get(':id/decrypt')
  @UseGuards(DocumentAccessGuard)
  @UseInterceptors(AuditInterceptor)
  @Action('DOWNLOAD')
  async decryptDocument(
    @Param('id') documentId: string,
    @Query('userId') userId: string,
    @Res({ passthrough: true }) response: any,
    @Req() req: any,
  ): Promise<StreamableFile> {
    if (!documentId) {
      throw new BadRequestException('Document ID is required');
    }
    if (!userId) {
      throw new BadRequestException('User ID is required');
    }

    // Use authenticated user's ID for watermark
    const authenticatedUserId = req.user?.sub || req.user?.id || userId;
    return this.documentService.downloadDecryptedDocument(
      documentId,
      response,
      authenticatedUserId,
    );
  }
}
