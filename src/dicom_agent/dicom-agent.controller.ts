import {
  BadRequestException,
  Body,
  Controller,
  ForbiddenException,
  Get,
  Header,
  Headers,
  HttpCode,
  HttpStatus,
  Logger,
  NotFoundException,
  Param,
  ParseUUIDPipe,
  Post,
  Req,
  Res,
  UseGuards,
} from '@nestjs/common';
import { Throttle } from '@nestjs/throttler';
import * as fs from 'fs';
import * as path from 'path';
import { AGENT_BUNDLE_FILES, AgentHeartbeatBody, DicomAgentService } from './dicom-agent.service';
import { DicomInstallerService } from './dicom-installer.service';
import { AuthGuard } from 'src/auth/auth.guard';
import { RolesGuard } from 'src/common/guards/roles.guard';
import { Roles } from 'src/common/decorators/roles.decorator';
import { Public } from 'src/common/decorators/public.decorator';
import {
  dicom_agent_command_type,
  role_type,
  security_level,
  uploader_type,
} from 'src/common/enum/all.enum';
import { MedicalDocumentService } from 'src/medical_document/medical_document.service';
import { PatientAccessService } from 'src/patient/patient-access.service';
import { AuthorizedInHandler } from 'src/common/decorators/authorized-in-handler.decorator';

// ═════════════════════════════════════════════════════════════════════════════
// Agent-facing endpoints.
// Public at the JWT level; every call except install/assets/bootstrap is
// authenticated with the facility id + per-facility secret headers.
// ═════════════════════════════════════════════════════════════════════════════

@Controller('dicom-agent')
export class DicomAgentController {
  private readonly logger = new Logger(DicomAgentController.name);

  constructor(
    private readonly agentService: DicomAgentService,
    private readonly documentService: MedicalDocumentService,
    private readonly installerService: DicomInstallerService,
  ) {}

  /** Windows installer. Contains no secret: it asks for the activation code. */
  @Public()
  @Get('install/latest.ps1')
  @Header('Content-Type', 'text/plain; charset=utf-8')
  @Header('Content-Disposition', 'inline; filename="install.ps1"')
  getWindowsInstaller(@Req() req: any) {
    return this.installerService.generateWindowsInstaller(this.apiBase(req));
  }

  /** Linux installer (recommended for dedicated gateway PCs). */
  @Public()
  @Get('install/latest.sh')
  @Header('Content-Type', 'text/x-shellscript; charset=utf-8')
  @Header('Content-Disposition', 'inline; filename="install.sh"')
  getLinuxInstaller(@Req() req: any) {
    return this.installerService.generateLinuxInstaller(this.apiBase(req));
  }

  /** Windows app (ShiffaGatewaySetup.exe, built by shiffa-dicom-agent/windows/build.ps1). */
  private windowsSetupPath(): string | null {
    const fromEnv = process.env.DICOM_AGENT_WINDOWS_SETUP;
    if (fromEnv && fs.existsSync(fromEnv)) return fromEnv;
    const dir = this.agentService.resolveAgentDir();
    const built = dir ? path.join(dir, 'windows', 'dist', 'ShiffaGatewaySetup.exe') : null;
    return built && fs.existsSync(built) ? built : null;
  }

  /** Is the Windows app available for download? (the page shows the button only then) */
  @Public()
  @Get('download/windows/info')
  getWindowsSetupInfo() {
    const file = this.windowsSetupPath();
    if (!file) return { available: false };
    const st = fs.statSync(file);
    return { available: true, size: st.size, updatedAt: st.mtime.toISOString() };
  }

  @Public()
  @Get('download/windows')
  getWindowsSetup(@Res() res: any) {
    const file = this.windowsSetupPath();
    if (!file) throw new NotFoundException('The Windows app is not available on this server yet');
    res.setHeader('Content-Type', 'application/vnd.microsoft.portable-executable');
    res.setHeader('Content-Disposition', 'attachment; filename="ShiffaGatewaySetup.exe"');
    res.setHeader('Cache-Control', 'no-cache');
    fs.createReadStream(file).pipe(res);
  }

  /** Version + sha256 of every agent file (used by installers and UPDATE). */
  @Public()
  @Get('assets/manifest.json')
  getManifest() {
    return this.agentService.getAgentManifest();
  }

  /** Agent bundle files, whitelisted (no path traversal). */
  @Public()
  @Get('assets/:filename')
  async getAgentAsset(@Param('filename') filename: string, @Res() res: any) {
    if (!(AGENT_BUNDLE_FILES as readonly string[]).includes(filename)) {
      throw new NotFoundException('Asset not found');
    }
    const dir = this.agentService.resolveAgentDir();
    const filePath = dir ? path.join(dir, filename) : null;
    if (!filePath || !fs.existsSync(filePath)) {
      this.logger.error(`Agent asset '${filename}' not available on this server`);
      throw new NotFoundException(`Agent asset '${filename}' not available`);
    }
    res.setHeader(
      'Content-Type',
      filename.endsWith('.json') ? 'application/json' : 'text/plain; charset=utf-8',
    );
    res.setHeader('Cache-Control', 'no-store');
    res.send(fs.readFileSync(filePath));
  }

  /** First boot: activation code -> permanent facility credentials. */
  @Public()
  @Throttle({ default: { limit: 5, ttl: 600000 } })
  @Post('bootstrap')
  @HttpCode(HttpStatus.OK)
  async bootstrap(
    @Body()
    body: { activationCode: string; companions?: Array<{ clinicId?: string; webhookSecret?: string }> },
  ) {
    // companions = facilities this gateway already serves (same-owner check)
    return this.agentService.bootstrapAgent(body?.activationCode, body?.companions ?? []);
  }

  /** Polled every 10 s: worklist entries to create / delete. */
  @Public()
  @Get('pending-work')
  async pendingWork(
    @Headers('x-clinic-id') clinicId: string,
    @Headers('x-agent-secret') secret: string,
  ) {
    await this.agentService.verifyAgentSecret(clinicId, secret);
    return this.agentService.getPendingWork(clinicId);
  }

  /** Outcome of a worklist create/delete on the local Orthanc. */
  @Public()
  @Post('mwl-result')
  @HttpCode(HttpStatus.OK)
  async mwlResult(
    @Headers('x-clinic-id') clinicId: string,
    @Headers('x-agent-secret') secret: string,
    @Body()
    body: {
      orderId: string;
      success: boolean;
      action?: 'CREATE' | 'REMOVE';
      worklistId?: string | null;
      error?: string;
    },
  ) {
    await this.agentService.verifyAgentSecret(clinicId, secret);
    await this.agentService.markMwlResult(clinicId, body);
    return { ok: true };
  }

  /** A stable study was uploaded (upload-archive) and must be linked. */
  @Public()
  @Post('study-ready')
  @HttpCode(HttpStatus.OK)
  async studyReady(
    @Headers('x-clinic-id') clinicId: string,
    @Headers('x-agent-secret') secret: string,
    @Body()
    body: {
      studyInstanceUid: string;
      accessionNumber?: string | null;
      documentId?: string | null;
      seriesCount?: number;
      imageCount?: number;
      modality?: string | null;
      studyDescription?: string | null;
    },
  ) {
    await this.agentService.verifyAgentSecret(clinicId, secret);
    if (!body?.studyInstanceUid) {
      throw new BadRequestException('studyInstanceUid is required');
    }
    const res = await this.agentService.handleStudyReady(clinicId, body);
    return { ok: true, ...res };
  }

  /**
   * Streams the study ZIP straight into encrypted storage (busboy, no RAM
   * buffering). The document stays facility-owned until study-ready links it.
   */
  @Public()
  @Post('upload-archive')
  @HttpCode(HttpStatus.OK)
  async uploadArchive(
    @Headers('x-clinic-id') clinicId: string,
    @Headers('x-agent-secret') secret: string,
    @Req() req: any,
  ) {
    await this.agentService.verifyAgentSecret(clinicId, secret);

    const Busboy = require('busboy');
    return new Promise((resolve, reject) => {
      const bb = Busboy({
        headers: req.headers,
        limits: { files: 1, fileSize: 500 * 1024 * 1024 + 1, fields: 20 },
      });
      let activeFile: any = null;
      let settled = false;
      const fail = (err: any) => {
        if (settled) return;
        settled = true;
        if (activeFile && !activeFile.destroyed) activeFile.destroy(err);
        reject(err);
      };
      const metadata: any = {
        uploaderId: null,
        uploaderType: uploader_type.CLINIC,
        documentType: 'DICOM_ARCHIVE',
        title: `DICOM ${new Date().toISOString().slice(0, 10)}`,
        securityLevel: security_level.PRIVATE,
        documentDate: new Date().toISOString(),
        tags: ['dicom', 'zip'],
      };
      let fileUploadPromise: Promise<any> | null = null;

      bb.on('file', (name: string, file: any) => {
        if (name !== 'file') {
          file.resume();
          return;
        }
        activeFile = file;
        // Over the parser limit: fail instead of storing a truncated archive
        file.on('limit', () =>
          file.destroy(new BadRequestException('Archive exceeds the maximum allowed size.')),
        );
        try {
          const estimatedSize = req.headers['content-length']
            ? parseInt(req.headers['content-length'], 10)
            : 0;
          fileUploadPromise = this.documentService.uploadFileStreamed(
            file,
            estimatedSize,
            'zip',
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
            resolve({ documentId: doc.id });
          })
          .catch(async (err) => {
            // Retried upload of the same study: return the stored archive.
            const m = /ID: ([0-9a-f-]{36})/i.exec(err?.message ?? '');
            if (err?.status === 409 && m) {
              const existing = await this.agentService.findOwnArchive(m[1], clinicId);
              if (existing && !settled) {
                settled = true;
                return resolve({ documentId: existing, duplicate: true });
              }
            }
            fail(err);
          });
      });
      bb.on('error', (err: any) => fail(err));
      req.on('error', (err: any) => {
        req.unpipe(bb);
        fail(err);
      });
      // Gateway connection dropped mid-upload: abort (it retries the whole archive)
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

  /**
   * Every 30 s. Body: health report + command acks.
   * Reply: desired state (ACTIVE/PAUSED) + commands to run.
   */
  @Public()
  @Post('heartbeat')
  @HttpCode(HttpStatus.OK)
  async heartbeat(
    @Headers('x-clinic-id') clinicId: string,
    @Headers('x-agent-secret') secret: string,
    @Body() body: AgentHeartbeatBody,
  ) {
    const clinic = await this.agentService.verifyAgentSecret(clinicId, secret);
    return this.agentService.recordHeartbeat(clinic, body ?? {});
  }

  private apiBase(req: any): string {
    const configured = process.env.PUBLIC_API_URL || process.env.API_PUBLIC_URL;
    if (configured) return configured.replace(/\/$/, '');
    const proto = req.headers['x-forwarded-proto'] || req.protocol || 'https';
    const host = req.get('host') || 'api.shiffa.dz';
    return `${proto}://${host}`;
  }
}

// ═════════════════════════════════════════════════════════════════════════════
// Facility-facing endpoints (Settings page): the facility's own gateway.
// Any facility type may run a gateway (radiology centers, clinics with
// imaging devices). Access: facility owner / manager only.
// ═════════════════════════════════════════════════════════════════════════════

@Controller('imaging-gateway')
@UseGuards(AuthGuard)
@AuthorizedInHandler('canAccessClinic / assertCanManage against :clinicId in every handler')
export class ImagingGatewayController {
  constructor(
    private readonly agentService: DicomAgentService,
    private readonly access: PatientAccessService,
  ) {}

  /** Owner / manager, or staff granted MANAGE_DICOM_AGENT at this facility. */
  private async assertCanManage(user: any, clinicId: string) {
    if (!(await this.access.hasFacilityPermission(user, clinicId, 'MANAGE_DICOM_AGENT'))) {
      throw new ForbiddenException(
        'You are not allowed to manage the imaging gateway of this facility',
      );
    }
  }

  /**
   * Read-only gateway state for everyone working at the facility (worklist
   * badge of technicians / reception). Same status as the panel, no details.
   */
  @Get(':clinicId/status')
  async status(
    @Param('clinicId', new ParseUUIDPipe()) clinicId: string,
    @Req() req: any,
  ) {
    if (!(await this.access.canAccessClinic(req.user, clinicId))) {
      throw new ForbiddenException('No access to this facility');
    }
    const o: any = await this.agentService.getAgentOverview(clinicId);
    return { status: o?.status ?? 'NOT_INSTALLED', lastHeartbeatAt: o?.lastHeartbeatAt ?? null };
  }

  @Get(':clinicId')
  async overview(
    @Param('clinicId', new ParseUUIDPipe()) clinicId: string,
    @Req() req: any,
  ) {
    await this.assertCanManage(req.user, clinicId);
    return this.agentService.getAgentOverview(clinicId);
  }

  @Post(':clinicId/activation-code')
  async activationCode(
    @Param('clinicId', new ParseUUIDPipe()) clinicId: string,
    @Req() req: any,
  ) {
    await this.assertCanManage(req.user, clinicId);
    return this.agentService.generateActivationCode(clinicId);
  }

  /** Release the gateway of this facility (it can then be connected elsewhere). */
  @Post(':clinicId/disconnect')
  async disconnect(
    @Param('clinicId', new ParseUUIDPipe()) clinicId: string,
    @Req() req: any,
  ) {
    await this.assertCanManage(req.user, clinicId);
    return this.agentService.disconnectAgent(clinicId);
  }

  @Post(':clinicId/commands')
  async command(
    @Param('clinicId', new ParseUUIDPipe()) clinicId: string,
    @Body() body: { type: dicom_agent_command_type; payload?: Record<string, any> },
    @Req() req: any,
  ) {
    await this.assertCanManage(req.user, clinicId);
    if (!Object.values(dicom_agent_command_type).includes(body?.type)) {
      throw new BadRequestException('Unknown command');
    }
    const cmd = await this.agentService.createCommand(
      clinicId,
      body.type,
      req.user?.sub,
      body.payload ?? {},
    );
    return { id: cmd.id, type: cmd.type, status: cmd.status, createdAt: cmd.createdAt };
  }
}

// ═════════════════════════════════════════════════════════════════════════════
// Platform admin: fleet of every installed gateway.
// ═════════════════════════════════════════════════════════════════════════════

@Controller('admin/imaging-fleet')
@UseGuards(AuthGuard, RolesGuard)
@Roles(role_type.SUPER_ADMIN, role_type.ADMIN)
export class ImagingFleetAdminController {
  constructor(private readonly agentService: DicomAgentService) {}

  @Get()
  async fleet() {
    return this.agentService.getFleetStatus();
  }
}
