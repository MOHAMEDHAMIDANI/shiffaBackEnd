// src/encryption/key-rotation.controller.ts
import {
  Controller,
  Post,
  Get,
  Body,
  UseGuards,
  HttpStatus,
  HttpException,
} from '@nestjs/common';
import { KeyRotationService, RotationOptions } from './key-rotation.service';
import { AuthGuard } from '../auth/auth.guard';
import { RolesGuard } from '../common/guards/roles.guard';
import { Roles } from '../common/decorators/roles.decorator';
import { role_type } from '../common/enum/all.enum';

@Controller('admin/key-rotation')
@UseGuards(AuthGuard, RolesGuard)
@Roles(role_type.SUPER_ADMIN)
export class KeyRotationController {
  constructor(private readonly keyRotationService: KeyRotationService) {}

  /**
   * Check rotation status
   * GET /admin/key-rotation/status
   */
  @Get('status')
  async checkStatus() {
    try {
      const status = await this.keyRotationService.checkRotationStatus();

      const r = status.report;
      const recommendation = r.missingVersions.length
        ? `CRITICAL: data needs key version(s) ${r.missingVersions.join(', ')} which are not loaded. Restore ENCRYPTION_KEY_${r.missingVersions[0].toUpperCase()}.`
        : status.columnsNeedingRotation.length > 0
          ? 'Run POST /admin/key-rotation/rotate to move values to the active key'
          : r.filesNeedingRekey > 0
            ? 'Run POST /admin/key-rotation/rotate-files to give stored files their own data keys'
            : 'All data is on the active key — older keys are no longer needed by any data';

      return {
        statusCode: HttpStatus.OK,
        message: 'Rotation status retrieved successfully',
        data: {
          activeVersion: r.activeVersion,
          loadedVersions: r.loadedVersions,
          /** key version → how many values / files need it */
          usage: r.usage,
          missingVersions: r.missingVersions,
          /** an old key may only be removed when it no longer appears in `usage` */
          safeToRemove: r.loadedVersions.filter((v) => v !== r.activeVersion && !r.usage[v]),
          totalColumns: status.totalColumns,
          columnsNeedingRotation: status.columnsNeedingRotation.length,
          details: status.columnsNeedingRotation,
          files: r.files,
          filesNeedingRekey: r.filesNeedingRekey,
          fileRekeyJob: status.rekey,
          scannedAt: r.scannedAt,
          recommendation,
        },
      };
    } catch (error) {
      throw new HttpException(
        {
          statusCode: HttpStatus.INTERNAL_SERVER_ERROR,
          message: 'Failed to check rotation status',
          error: error.message,
        },
        HttpStatus.INTERNAL_SERVER_ERROR,
      );
    }
  }

  /**
   * Perform key rotation
   * POST /admin/key-rotation/rotate
   *
   * WARNING: This should be protected with authentication and admin role!
   */
  @Post('rotate')
  async rotateKeys(@Body() options?: RotationOptions) {
    try {
      const result =
        await this.keyRotationService.rotateEncryptionKeys(options);

      const totalRotated = result.summary.reduce(
        (acc, curr) => acc + curr.wouldRotate,
        0,
      );
      const totalFailed = result.summary.reduce(
        (acc, curr) => acc + curr.wouldFail,
        0,
      );

      return {
        statusCode: result.success ? HttpStatus.OK : HttpStatus.PARTIAL_CONTENT,
        message: result.success
          ? `Successfully processed rotation`
          : 'Key rotation completed with errors',
        data: {
          success: result.success,
          isDryRun: !!options?.dryRun,
          totalRotated,
          totalFailed,
          summary: result.summary,
          errors: result.errors,
        },
      };
    } catch (error) {
      throw new HttpException(
        {
          statusCode: HttpStatus.INTERNAL_SERVER_ERROR,
          message: 'Failed to perform key rotation',
          error: error.message,
        },
        HttpStatus.INTERNAL_SERVER_ERROR,
      );
    }
  }

  /**
   * Give every stored file (documents, chat attachments) its own data key,
   * so master keys only protect those small keys. Runs in the background;
   * follow it with GET /admin/key-rotation/status (fileRekeyJob, filesNeedingRekey).
   * POST /admin/key-rotation/rotate-files
   */
  @Post('rotate-files')
  async rotateFiles() {
    try {
      const r = await this.keyRotationService.rotateFileEncryption();
      return {
        statusCode: HttpStatus.ACCEPTED,
        message: r.pending
          ? `Re-keying ${r.pending} file(s) in the background`
          : 'No file needs re-keying',
        data: r,
      };
    } catch (error) {
      throw new HttpException(
        {
          statusCode: HttpStatus.INTERNAL_SERVER_ERROR,
          message: 'Failed to start file re-keying',
          error: error.message,
        },
        HttpStatus.INTERNAL_SERVER_ERROR,
      );
    }
  }

  /**
   * Test endpoint to verify encryption setup
   * GET /admin/key-rotation/test
   */
  @Get('test')
  async testEncryption() {
    return {
      statusCode: HttpStatus.OK,
      message: 'Key rotation controller is working',
      timestamp: new Date().toISOString(),
    };
  }
}
