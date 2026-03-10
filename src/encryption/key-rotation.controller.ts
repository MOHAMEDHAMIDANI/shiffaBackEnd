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
import { KeyRotationService } from './key-rotation.service';
import { AuthGuard } from '../auth/auth.guard';
import { RolesGuard } from '../common/guards/roles.guard';
import { Roles } from '../common/decorators/roles.decorator';
import { role_type } from '../common/enum/all.enum';

@Controller('admin/key-rotation')
@UseGuards(AuthGuard, RolesGuard)
@Roles(role_type.ADMIN)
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
            
            return {
                statusCode: HttpStatus.OK,
                message: 'Rotation status retrieved successfully',
                data: {
                    totalColumns: status.totalColumns,
                    columnsNeedingRotation: status.columnsNeedingRotation.length,
                    details: status.columnsNeedingRotation,
                    recommendation: status.columnsNeedingRotation.length > 0
                        ? 'Key rotation recommended'
                        : 'All keys are up to date',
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
    async rotateKeys() {
        try {
            const result = await this.keyRotationService.rotateEncryptionKeys();
            
            return {
                statusCode: result.success ? HttpStatus.OK : HttpStatus.PARTIAL_CONTENT,
                message: result.success
                    ? `Successfully rotated ${result.rotated} records`
                    : 'Key rotation completed with errors',
                data: {
                    success: result.success,
                    summary: {
                        recordsRotated: result.rotated,
                        failures: result.failed,
                    },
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
     * Rotate file encryption
     * POST /admin/key-rotation/rotate-files
     */
    @Post('rotate-files')
    async rotateFiles(@Body() body: { filePaths: string[] }) {
        try {
            if (!body.filePaths || !Array.isArray(body.filePaths)) {
                throw new HttpException(
                    {
                        statusCode: HttpStatus.BAD_REQUEST,
                        message: 'filePaths must be an array of strings',
                    },
                    HttpStatus.BAD_REQUEST,
                );
            }

            const result = await this.keyRotationService.rotateFileEncryption(
                body.filePaths,
            );
            
            return {
                statusCode: result.success ? HttpStatus.OK : HttpStatus.PARTIAL_CONTENT,
                message: `File rotation completed: ${result.rotated} files rotated, ${result.failed} failed`,
                data: {
                    success: result.success,
                    filesRotated: result.rotated,
                    failures: result.failed,
                },
            };
        } catch (error) {
            throw new HttpException(
                {
                    statusCode: HttpStatus.INTERNAL_SERVER_ERROR,
                    message: 'Failed to rotate file encryption',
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
