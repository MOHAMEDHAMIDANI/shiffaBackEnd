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
import { Public } from 'src/common/decorators';

@Controller('admin/key-rotation')
// @UseGuards(AuthGuard, RolesGuard)
// @Roles(role_type.ADMIN)
@Public() // Remove this in production to secure the endpoints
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
    async rotateKeys(@Body() options?: RotationOptions) {
        try {
            const result = await this.keyRotationService.rotateEncryptionKeys(options);
            
            const totalRotated = result.summary.reduce((acc, curr) => acc + curr.wouldRotate, 0);
            const totalFailed = result.summary.reduce((acc, curr) => acc + curr.wouldFail, 0);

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
     * Rotate file encryption
     * POST /admin/key-rotation/rotate-files
     * 
     * Currently unsupported for Supabase storage
     */
    @Post('rotate-files')
    async rotateFiles(@Body() body: { filePaths: string[] }) {
        throw new HttpException(
            {
                statusCode: HttpStatus.NOT_IMPLEMENTED,
                message: 'Not Implemented: File rotation for Supabase storage is not yet supported in this phase.',
            },
            HttpStatus.NOT_IMPLEMENTED,
        );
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
