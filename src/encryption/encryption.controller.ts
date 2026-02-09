// src/encryption/encryption.controller.ts
import { 
    Controller, 
    Post, 
    Body, 
    UseGuards,
    HttpStatus,
    HttpException,
    Get,
} from '@nestjs/common';
import { EncryptionService } from './encryption.service';
import { FileEncryptionService } from './file-encryption.service';
import { AuthGuard } from '../auth/auth.guard';

@Controller('admin/encryption')
@UseGuards(AuthGuard)
export class EncryptionController {
    constructor(
        private readonly encryptionService: EncryptionService,
        private readonly fileEncryptionService: FileEncryptionService,
    ) {}

    /**
     * Test encryption/decryption
     * POST /admin/encryption/test
     */
    @Post('test')
    async testEncryption(@Body() body: { text: string }) {
        try {
            if (!body.text) {
                throw new HttpException(
                    {
                        statusCode: HttpStatus.BAD_REQUEST,
                        message: 'text field is required',
                    },
                    HttpStatus.BAD_REQUEST,
                );
            }

            const encrypted = this.encryptionService.encrypt(body.text);
            const decrypted = this.encryptionService.decrypt(encrypted);

            return {
                statusCode: HttpStatus.OK,
                message: 'Encryption test successful',
                data: {
                    original: body.text,
                    encrypted: encrypted,
                    decrypted: decrypted,
                    match: body.text === decrypted,
                },
            };
        } catch (error) {
            throw new HttpException(
                {
                    statusCode: HttpStatus.INTERNAL_SERVER_ERROR,
                    message: 'Encryption test failed',
                    error: error.message,
                },
                HttpStatus.INTERNAL_SERVER_ERROR,
            );
        }
    }

    /**
     * Encrypt text
     * POST /admin/encryption/encrypt
     */
    @Post('encrypt')
    async encrypt(@Body() body: { text: string }) {
        try {
            if (!body.text) {
                throw new HttpException(
                    {
                        statusCode: HttpStatus.BAD_REQUEST,
                        message: 'text field is required',
                    },
                    HttpStatus.BAD_REQUEST,
                );
            }

            const encrypted = this.encryptionService.encrypt(body.text);

            return {
                statusCode: HttpStatus.OK,
                message: 'Text encrypted successfully',
                data: {
                    encrypted,
                },
            };
        } catch (error) {
            throw new HttpException(
                {
                    statusCode: HttpStatus.INTERNAL_SERVER_ERROR,
                    message: 'Encryption failed',
                    error: error.message,
                },
                HttpStatus.INTERNAL_SERVER_ERROR,
            );
        }
    }

    /**
     * Decrypt text
     * POST /admin/encryption/decrypt
     */
    @Post('decrypt')
    async decrypt(@Body() body: { encryptedText: string }) {
        try {
            if (!body.encryptedText) {
                throw new HttpException(
                    {
                        statusCode: HttpStatus.BAD_REQUEST,
                        message: 'encryptedText field is required',
                    },
                    HttpStatus.BAD_REQUEST,
                );
            }

            const decrypted = this.encryptionService.decrypt(body.encryptedText);

            return {
                statusCode: HttpStatus.OK,
                message: 'Text decrypted successfully',
                data: {
                    decrypted,
                },
            };
        } catch (error) {
            throw new HttpException(
                {
                    statusCode: HttpStatus.INTERNAL_SERVER_ERROR,
                    message: 'Decryption failed',
                    error: error.message,
                },
                HttpStatus.INTERNAL_SERVER_ERROR,
            );
        }
    }

    /**
     * Get encryption service status
     * GET /admin/encryption/status
     */
    @Get('status')
    async getStatus() {
        try {
            return {
                statusCode: HttpStatus.OK,
                message: 'Encryption service is operational',
                data: {
                    algorithm: 'aes-256-gcm',
                    keyLength: 256,
                    status: 'active',
                    timestamp: new Date().toISOString(),
                },
            };
        } catch (error) {
            throw new HttpException(
                {
                    statusCode: HttpStatus.INTERNAL_SERVER_ERROR,
                    message: 'Failed to retrieve encryption status',
                    error: error.message,
                },
                HttpStatus.INTERNAL_SERVER_ERROR,
            );
        }
    }
}
