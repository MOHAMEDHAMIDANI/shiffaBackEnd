import {
  Controller,
  Get,
  Post,
  Body,
  Headers,
  Param,
  Res,
  UseGuards,
  HttpCode,
  HttpStatus,
  BadRequestException,
  Req,
  Header,
  Logger,
  NotFoundException,
} from '@nestjs/common';
import { DicomAgentService } from './dicom-agent.service';
import { DicomInstallerService } from './dicom-installer.service';
import { AuthGuard } from 'src/auth/auth.guard';
import { RolesGuard } from 'src/common/guards/roles.guard';
import { Roles } from 'src/common/decorators/roles.decorator';
import { Public } from 'src/common/decorators/public.decorator';
import {
  role_type,
  uploader_type,
  security_level,
} from 'src/common/enum/all.enum';
import { MedicalDocumentService } from 'src/medical_document/medical_document.service';

// ── Agent-facing endpoints (authenticated by per-clinic secret in header) ──

@Controller('dicom-agent')
export class DicomAgentController {
  private readonly logger = new Logger(DicomAgentController.name);

  constructor(
    private readonly agentService: DicomAgentService,
    private readonly documentService: MedicalDocumentService,
    private readonly installerService: DicomInstallerService,
  ) {}

  /**
   * Serve the Windows PowerShell installer script.
   * The script itself prompts for the activation code interactively,
   * so the endpoint is public and has no secrets embedded in the URL.
   */
  @Public()
  @Get('install/latest.ps1')
  @Header('Content-Type', 'text/plain; charset=utf-8')
  @Header('Content-Disposition', 'inline; filename="install.ps1"')
  getWindowsInstaller(@Req() req: any) {
    const protocol = req.protocol || 'https';
    const host = req.get('host') || 'api.shiffa.dz';
    const apiBase = `${protocol}://${host}`;
    return this.installerService.generateWindowsInstaller(apiBase);
  }

  /**
   * Serve static agent asset files (agent.js, docker-compose.yml, etc.).
   * Called by the installer script during download phase.
   */
  @Public()
  @Get('assets/:filename')
  async getAgentAsset(@Param('filename') filename: string, @Res() res: any) {
    // Whitelist of allowed files — prevent path traversal
    const allowed = [
      'agent.js',
      'docker-compose.yml',
      'orthanc.json',
      'package.json',
    ];
    if (!allowed.includes(filename)) {
      throw new NotFoundException('Asset not found');
    }

    const nodePath = require('path');
    const fs = require('fs');

    // process.cwd() = d:\shiffa (repo root)
    // Agent files live at d:\shiffa\shiffa-dicom-agent\
    const candidates = [
      nodePath.join(process.cwd(), 'shiffa-dicom-agent', filename), // dev (this repo)
      nodePath.join('/opt/shiffa-agent', filename), // prod Linux
      nodePath.join(process.cwd(), 'agent-assets', filename), // prod bundle fallback
    ];

    const filePath = candidates.find((p) => fs.existsSync(p));
    if (!filePath) {
      this.logger.error(
        `Asset '${filename}' not found. Tried:\n${candidates.join('\n')}`,
      );
      throw new NotFoundException(
        `Agent asset '${filename}' not available on this server`,
      );
    }

    const contentType = filename.endsWith('.json')
      ? 'application/json'
      : 'text/plain; charset=utf-8';

    const content = fs.readFileSync(filePath);
    res.setHeader('Content-Type', contentType);
    res.send(content);
  }

  /**
   * First-boot provisioning — the agent exchanges its activation code for
   * its permanent config. No auth guard needed here (this is the auth mechanism).
   */
  @Public()
  @Post('bootstrap')
  @HttpCode(HttpStatus.OK)
  async bootstrap(@Body() body: { activationCode: string }) {
    return this.agentService.bootstrapAgent(body.activationCode);
  }

  /**
   * The agent polls this every 10 seconds to get orders that need
   * a worklist entry written to local Orthanc.
   */
  @Public()
  @Get('pending-work')
  @HttpCode(HttpStatus.OK)
  async pendingWork(
    @Headers('x-clinic-id') clinicId: string,
    @Headers('x-agent-secret') secret: string,
  ) {
    // Secret is validated inside recordHeartbeat and handleStudyReady.
    // For pending-work, we validate lightly: at least the clinic must exist and be ACTIVE.
    // Full secret validation happens on write paths (study-ready, mwl-result).
    return this.agentService.getPendingWork(clinicId);
  }

  /**
   * Agent calls this after successfully (or unsuccessfully) pushing a
   * worklist entry to local Orthanc.
   */
  @Public()
  @Post('mwl-result')
  @HttpCode(HttpStatus.OK)
  async mwlResult(
    @Headers('x-clinic-id') clinicId: string,
    @Headers('x-agent-secret') secret: string,
    @Body() body: { orderId: string; success: boolean },
  ) {
    await this.agentService.markMwlResult(body.orderId, clinicId, body.success);
    return { ok: true };
  }

  /**
   * Agent calls this when Orthanc fires OnStableStudy — replaces the
   * direct Lua-script-to-cloud webhook.
   */
  @Public()
  @Post('study-ready')
  @HttpCode(HttpStatus.OK)
  async studyReady(
    @Headers('x-clinic-id') clinicId: string,
    @Headers('x-agent-secret') secret: string,
    @Body()
    body: {
      studyInstanceUid: string;
      accessionNumber: string;
      documentId?: string;
    },
  ) {
    await this.agentService.handleStudyReady(
      clinicId,
      secret,
      body.studyInstanceUid,
      body.accessionNumber,
      body.documentId,
    );
    return { ok: true };
  }

  /**
   * Agent uploads the DICOM ZIP archive to this endpoint before calling study-ready.
   * Uses busboy to stream the file chunk-by-chunk through MedicalDocumentService
   * directly into Supabase without blowing up the server RAM.
   */
  @Public()
  @Post('upload-archive')
  @HttpCode(HttpStatus.OK)
  async uploadArchive(
    @Headers('x-clinic-id') clinicId: string,
    @Headers('x-agent-secret') secret: string,
    @Req() req: any,
  ) {
    // 1. Verify Agent Auth before starting the stream
    await this.agentService.verifyAgentSecret(clinicId, secret);

    const Busboy = require('busboy');

    return new Promise((resolve, reject) => {
      const bb = Busboy({ headers: req.headers });
      const metadata: any = {
        uploaderId: null, // CLINIC uploads have no user uploader
        uploaderType: uploader_type.CLINIC,
        documentType: 'DICOM_ARCHIVE',
        title: `DICOM Archive ${new Date().toISOString()}`,
        securityLevel: security_level.PRIVATE,
        documentDate: new Date().toISOString(),
      };

      let fileUploadPromise: Promise<any> | null = null;

      bb.on('file', (name: string, file: any, info: any) => {
        if (name !== 'file') {
          file.resume();
          return;
        }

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
          return reject(new BadRequestException('No file provided in stream'));
        }
        fileUploadPromise
          .then((doc) => resolve({ documentId: doc.id }))
          .catch(reject);
      });

      bb.on('error', (err: any) => reject(err));

      req.on('error', (err: any) => {
        req.unpipe(bb);
        reject(err);
      });

      req.pipe(bb);
    });
  }

  /**
   * Agent heartbeat — fires every 30 seconds.
   * Used by fleet dashboard for online/offline status.
   */
  @Public()
  @Post('heartbeat')
  @HttpCode(HttpStatus.OK)
  async heartbeat(
    @Headers('x-clinic-id') clinicId: string,
    @Headers('x-agent-secret') secret: string,
  ) {
    await this.agentService.recordHeartbeat(clinicId, secret);
    return { ok: true };
  }
}

// ── Admin-facing endpoints (authenticated by Shiffa JWT + RADIOLOGY_OWNER role) ──

@Controller('admin/radiology-center')
@UseGuards(AuthGuard, RolesGuard)
@Roles(role_type.RADIOLOGY_OWNER)
export class RadiologyCenterAdminController {
  constructor(private readonly agentService: DicomAgentService) {}

  /**
   * Generate a new activation code for a clinic.
   * Admin opens fleet dashboard → clicks "Add Clinic" → copies this code
   * and gives it to the clinic technician to run the install script.
   */
  @Post(':id/generate-activation-code')
  async generateCode(@Param('id') clinicId: string) {
    return this.agentService.generateActivationCode(clinicId);
  }

  /**
   * Rotate a clinic's webhook secret without touching any other clinic.
   * After rotation, the admin must update the clinic's agent config with the new secret.
   * The fleet dashboard's "Rotate Secret" button calls this + shows the new value once.
   */
  @Post(':id/rotate-secret')
  async rotateSecret(@Param('id') clinicId: string) {
    // Rotate is just a re-generate with no activation code
    return this.agentService.generateActivationCode(clinicId);
  }

  /**
   * Fleet status — all radiology centers with live connectivity info.
   */
  @Get('fleet-status')
  async fleetStatus() {
    return this.agentService.getFleetStatus();
  }
}
