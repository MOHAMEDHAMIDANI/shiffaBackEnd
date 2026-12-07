import { ActingPatientAware, ActingPatientId } from 'src/patient/acting-patient';
import { ALLOWED_UPLOAD_EXTENSIONS } from './upload-rules';
import {
  Controller,
  Inject,
  forwardRef,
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
  ForbiddenException,
  ParseIntPipe,
  DefaultValuePipe,
  Res,
  Req,
  UploadedFile,
  StreamableFile,
  Headers,
  UnauthorizedException,
} from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { ConfigService } from '@nestjs/config';
import { Throttle } from '@nestjs/throttler';
import { Request, Response } from 'express';
import { Public } from 'src/common/decorators/public.decorator';
import { FileInterceptor } from '@nestjs/platform-express';
import { MedicalDocumentService } from './medical_document.service';
import { PatientService } from 'src/patient/patient.service';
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
import { PatientAccessGuard, PatientAccess } from 'src/patient/patient-access.guard';
import { PatientAccessService } from 'src/patient/patient-access.service';
import { AuthorizedInHandler } from 'src/common/decorators/authorized-in-handler.decorator';

@Controller('medical-documents')
@UseGuards(AuthGuard)
export class MedicalDocumentController {
  constructor(
    private readonly documentService: MedicalDocumentService,
    @Inject(forwardRef(() => PatientService))
    private readonly patientService: PatientService,
    private readonly patientAccessService: PatientAccessService,
    private readonly jwtService: JwtService,
    private readonly configService: ConfigService,
  ) {}

  /**
   * Short-lived view tokens (mobile app viewers): the app opens a web viewer page in a WebView,
   * which has no session. The token carries the document id, is signed with its own secret
   * (derived, so it can never pass as an access token) and lives 10 minutes. It is separate from
   * the document's public share link, which it never touches.
   */
  private viewTokenSecret() {
    return `${this.configService.get<string>('ACCESS_TOKEN_SECRET')}:document-view`;
  }

  @UseGuards(PatientAccessGuard)
  @PatientAccess('contribute', { source: 'body', paramName: 'patientId' })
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
  @UseGuards(PatientAccessGuard)
  @PatientAccess('contribute', { source: 'body', paramName: 'patientId' })
  @Post('upload-file')
  // Held in memory: capped at 50 MB (large files and ZIPs go through upload-stream)
  @UseInterceptors(FileInterceptor('file', { limits: { fileSize: 50 * 1024 * 1024, files: 1 } }))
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
  @AuthorizedInHandler('canContributePatient on the target patient, own account otherwise')
  @Post('upload-stream')
  async uploadFileStream(@Req() req: any): Promise<MedicalDocumentEntity> {
    const Busboy = require('busboy');
    const { PassThrough } = require('stream');

    return new Promise((resolve, reject) => {
      // One file per request, hard size cap at the parser (zip max + 1 byte so
      // the service can tell "over the limit" apart from "exactly the limit").
      const bb = Busboy({
        headers: req.headers,
        limits: { files: 1, fileSize: 500 * 1024 * 1024 + 1, fields: 30, fieldSize: 64 * 1024 },
      });
      const metadata: any = {};
      let activeFile: any = null;
      let settled = false;
      const fail = (err: any) => {
        if (settled) return;
        settled = true;
        // stop the file stream so the storage upload fails and is cleaned up
        if (activeFile && !activeFile.destroyed) activeFile.destroy(err);
        reject(err);
      };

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

      bb.on('file', async (name: string, file: any, info: any) => {
        if (name !== 'file') {
          // Drain any unexpected file fields so busboy doesn't stall
          file.resume();
          return;
        }

        activeFile = file;
        // Over the parser limit: the stream is cut — fail instead of saving a truncated file
        file.on('limit', () =>
          file.destroy(new BadRequestException('File size exceeds the maximum allowed size.')),
        );

        // Force uploaderId strictly from authenticated JWT context
        metadata.uploaderId = req.user?.sub;
        if (!metadata.uploaderId || (!metadata.userId && !metadata.patientId)) {
          file.resume(); // drain to prevent stall
          return reject(
            new BadRequestException(
              'Metadata (userId or patientId) must be sent before the file in FormData',
            ),
          );
        }

        // Authorize contribute access to the target patient/user before processing file
        let targetPatientId = metadata.patientId;
        if (!targetPatientId && metadata.userId) {
          if (metadata.userId !== req.user?.sub) {
            targetPatientId = await this.patientAccessService.resolvePatientFromUser(metadata.userId);
            // Someone else's account without a patient record: nothing to check access against.
            if (!targetPatientId && !this.patientAccessService.isPlatformAdmin(req.user)) {
              file.resume();
              return reject(new ForbiddenException('You do not have permission to access this resource'));
            }
          }
        }

        if (targetPatientId) {
          const canContribute = await this.patientAccessService.canContributePatient(req.user, targetPatientId);
          if (!canContribute) {
            file.resume();
            return reject(new ForbiddenException('You do not have permission to access this resource'));
          }
        }

        try {
          const { filename } = info;
          // Safely extract the extension — filename may be a raw blob name or empty
          const parts = (filename || '').split('.');
          const fileExtension =
            parts.length > 1 ? parts.pop()!.toLowerCase() : '';

          const ALLOWED = ALLOWED_UPLOAD_EXTENSIONS;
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
          return fail(new BadRequestException('No file provided in stream'));
        }

        fileUploadPromise
          .then((doc) => {
            if (settled) return;
            settled = true;
            resolve(doc);
          })
          .catch(fail);
      });

      bb.on('error', (err: any) => fail(err));

      req.on('error', (err: any) => {
        req.unpipe(bb);
        fail(err);
      });
      // Client went away mid-upload: abort so nothing half-written is kept
      const interrupted = () => {
        req.unpipe(bb);
        fail(new BadRequestException('Upload interrupted'));
      };
      req.on('aborted', interrupted);
      req.on('close', () => {
        if (!req.complete) interrupted();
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
  @Throttle({ default: { limit: 20, ttl: 60000 } })
  @Get('public/:token/meta')
  async getPublicDocumentMeta(@Param('token') token: string) {
    return this.documentService.findByPublicToken(token);
  }

  /**
   * Streams (decrypts on the fly) a PUBLIC document identified by its share token.
   * No authentication required.
   */
  @Public()
  @Throttle({ default: { limit: 20, ttl: 60000 } })
  @Get('public/:token/file')
  async streamPublicDocument(
    @Param('token') token: string,
    @Headers('range') range: string | undefined,
    @Res() res: any,
  ): Promise<void> {
    return this.documentService.streamPublicDocument(token, range, res);
  }

  /** Streams a document for a short-lived view token (see `:id/view-token`). */
  @Public()
  @Throttle({ default: { limit: 60, ttl: 60000 } })
  @Get('view/:token/file')
  async streamViewTokenDocument(
    @Param('token') token: string,
    @Headers('range') range: string | undefined,
    @Res() res: any,
  ): Promise<void> {
    let payload: any;
    try {
      payload = await this.jwtService.verifyAsync(token, { secret: this.viewTokenSecret() });
    } catch {
      throw new UnauthorizedException('View link expired');
    }
    if (payload?.purpose !== 'document-view' || !payload?.doc) {
      throw new UnauthorizedException('View link expired');
    }
    return this.documentService.streamDocumentRange(payload.doc, range, res);
  }

  @AuthorizedInHandler('platform admins only, never in production')
  @Get('test-crypto')
  async testCrypto(@Req() req: any) {
    if (process.env.NODE_ENV === 'production') {
      throw new ForbiddenException('Endpoint disabled in production');
    }
    if (!this.patientAccessService.isPlatformAdmin(req.user)) {
      throw new ForbiddenException('Platform administrators only');
    }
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
    const sup = this.documentService['storageService'];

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
   * Patient portal: returns documents for the authenticated user, optionally scoped to a branch.
   */
  @Get('my-documents')
  @ActingPatientAware('VIEW')
  async getMyDocuments(
    @Req() req: any,
    @ActingPatientId() actingPatientId: string | undefined,
    @Query('branchId') branchId?: string,
    @Query('page', new DefaultValuePipe(1), ParseIntPipe) page: number = 1,
    @Query('limit', new DefaultValuePipe(50), ParseIntPipe) limit: number = 50,
  ): Promise<{ data: MedicalDocumentEntity[]; total: number }> {
    const userId = req.user?.sub || req.user?.id;
    if (!userId) {
      throw new BadRequestException('User ID not found in token');
    }

    if (actingPatientId) {
      const member = await this.patientService.getPatientById(actingPatientId);
      return this.documentService.getMyDocuments(
        member.id,
        member.userId ?? undefined,
        page,
        limit,
        branchId,
      );
    }

    let patientId: string | undefined;
    try {
      const patient = await this.patientService.getPatientByUserId(userId);
      patientId = patient?.id;
    } catch {
      // User may not have a patient record yet
    }

    return this.documentService.getMyDocuments(
      patientId,
      userId,
      page,
      limit,
      branchId,
    );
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

  /** Issues a 10-minute view token for a document the caller may view (same guard as `:id/view`). */
  @Post(':id/view-token')
  @UseGuards(DocumentAccessGuard)
  @UseInterceptors(AuditInterceptor)
  @Action('VIEW')
  async createViewToken(@Param('id') documentId: string, @Req() req: any) {
    const ttlSeconds = 600;
    const token = await this.jwtService.signAsync(
      { purpose: 'document-view', doc: documentId, sub: req.user?.sub },
      { secret: this.viewTokenSecret(), expiresIn: ttlSeconds },
    );
    return { token, expiresAt: new Date(Date.now() + ttlSeconds * 1000).toISOString() };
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

  @UseGuards(PatientAccessGuard)
  @PatientAccess('read', { source: 'param', paramName: 'userId', via: 'user' })
  @Get('user/:userId')
  async getUserDocuments(
    @Param('userId') userId: string,
    @Req() req: any,
    @Query('page', new DefaultValuePipe(1), ParseIntPipe) page: number,
    @Query('limit', new DefaultValuePipe(10), ParseIntPipe) limit: number,
  ): Promise<{ data: MedicalDocumentEntity[]; total: number }> {
    await this.assertCanReadUserDocuments(req.user, userId);
    if (page < 1 || limit < 1) {
      throw new BadRequestException('Page and limit must be positive integers');
    }
    return this.documentService.getUserDocuments(userId, page, limit);
  }

  @UseGuards(PatientAccessGuard)
  @PatientAccess('read', { source: 'param', paramName: 'patientId' })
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

  @UseGuards(PatientAccessGuard)
  @PatientAccess('read', { source: 'param', paramName: 'userId', via: 'user' })
  @Get('user/:userId/search')
  async searchDocuments(
    @Req() req: any,
    @Param('userId') userId: string,
    @Query('search') searchTerm: string,
    @Query('documentType') documentType?: string,
    @Query('securityLevel') securityLevel?: security_level,
    @Query('page', new DefaultValuePipe(1), ParseIntPipe) page: number = 1,
    @Query('limit', new DefaultValuePipe(10), ParseIntPipe) limit: number = 10,
  ): Promise<{ data: MedicalDocumentEntity[]; total: number }> {
    await this.assertCanReadUserDocuments(req.user, userId);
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

  @UseGuards(PatientAccessGuard)
  @PatientAccess('read', { source: 'param', paramName: 'userId', via: 'user' })
  @Get('user/:userId/appointment/:appointmentId')
  async getDocumentsByAppointment(
    @Param('appointmentId') appointmentId: string,
  ): Promise<MedicalDocumentEntity[]> {
    return this.documentService.getDocumentsByAppointment(appointmentId);
  }

  @UseGuards(PatientAccessGuard)
  @PatientAccess('read', { source: 'param', paramName: 'userId', via: 'user' })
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

  @UseGuards(PatientAccessGuard)
  @PatientAccess('read', { source: 'param', paramName: 'userId', via: 'user' })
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

  @AuthorizedInHandler('platform admins only')
  @Get('unverified/list')
  async getUnverifiedDocuments(
    @Req() req: any,
    @Query('page', new DefaultValuePipe(1), ParseIntPipe) page: number = 1,
    @Query('limit', new DefaultValuePipe(10), ParseIntPipe) limit: number = 10,
  ): Promise<{ data: MedicalDocumentEntity[]; total: number }> {
    const isPlatformAdmin = ['ADMIN', 'SUPER_ADMIN'].includes(req.user?.role ?? '');
    // The list spans every facility — platform admins only.
    if (!isPlatformAdmin) {
      throw new ForbiddenException('You do not have permission to access unverified documents');
    }
    if (page < 1 || limit < 1) {
      throw new BadRequestException('Page and limit must be positive integers');
    }
    return this.documentService.getUnverifiedDocuments(page, limit);
  }

  @UseGuards(PatientAccessGuard)
  @PatientAccess('read', { source: 'param', paramName: 'userId', via: 'user' })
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

  /** The user themselves, a platform admin, or staff who can read that user's patient record. */
  private async assertCanReadUserDocuments(user: any, userId: string) {
    const callerId = user?.sub || user?.id;
    if (callerId && callerId === userId) return;
    if (this.patientAccessService.isPlatformAdmin(user)) return;
    const patientId = await this.patientAccessService.resolvePatientFromUser(userId);
    if (patientId && (await this.patientAccessService.canReadPatient(user, patientId))) return;
    throw new ForbiddenException('You do not have permission to access these documents');
  }
}
