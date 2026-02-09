// src/encryption/file-encryption.service.ts
import { Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import * as crypto from 'crypto';
import * as fs from 'fs/promises';
import { createReadStream, createWriteStream } from 'fs';
import { pipeline } from 'stream/promises';

interface EncryptedFileMetadata {
    version: number;
    algorithm: string;
    iv: string;
    authTag: string;
    originalName: string;
    mimeType?: string;
    size: number;
}

@Injectable()
export class FileEncryptionService {
    private readonly logger = new Logger(FileEncryptionService.name);
    private readonly algorithm = 'aes-256-gcm';
    private readonly keyLength = 32;
    private readonly ivLength = 16;

    constructor(private configService: ConfigService) {}

    /**
     * CLIENT-SIDE ENCRYPTION: Encrypt file in chunks (streaming)
     * This is suitable for large files and provides better memory efficiency
     */
    async encryptFile(
        inputPath: string,
        outputPath: string,
        metadata?: { originalName?: string; mimeType?: string },
    ): Promise<EncryptedFileMetadata> {
        const key = this.getEncryptionKey();
        const iv = crypto.randomBytes(this.ivLength);
        
        const cipher = crypto.createCipheriv(this.algorithm, key, iv);
        
        // Create streams
        const input = createReadStream(inputPath);
        const output = createWriteStream(outputPath);

        // Encrypt file using stream pipeline
        await pipeline(input, cipher, output);

        // Get auth tag after encryption
        const authTag = cipher.getAuthTag();

        // Get file stats
        const stats = await fs.stat(inputPath);

        const fileMetadata: EncryptedFileMetadata = {
            version: this.getCurrentKeyVersion(),
            algorithm: this.algorithm,
            iv: iv.toString('base64'),
            authTag: authTag.toString('base64'),
            originalName: metadata?.originalName || inputPath.split('/').pop() || 'file',
            mimeType: metadata?.mimeType,
            size: stats.size,
        };

        // Save metadata alongside encrypted file
        await this.saveMetadata(outputPath, fileMetadata);

        this.logger.log(`File encrypted: ${inputPath} -> ${outputPath}`);
        return fileMetadata;
    }

    /**
     * CLIENT-SIDE DECRYPTION: Decrypt file in chunks (streaming)
     */
    async decryptFile(
        inputPath: string,
        outputPath: string,
        metadata?: EncryptedFileMetadata,
    ): Promise<void> {
        // Load metadata if not provided
        const fileMetadata = metadata || await this.loadMetadata(inputPath);
        
        const key = this.getEncryptionKey(fileMetadata.version);
        const iv = Buffer.from(fileMetadata.iv, 'base64');
        const authTag = Buffer.from(fileMetadata.authTag, 'base64');

        const decipher = crypto.createDecipheriv(this.algorithm, key, iv);
        decipher.setAuthTag(authTag);

        // Create streams
        const input = createReadStream(inputPath);
        const output = createWriteStream(outputPath);

        // Decrypt file using stream pipeline
        try {
            await pipeline(input, decipher, output);
            this.logger.log(`File decrypted: ${inputPath} -> ${outputPath}`);
        } catch (error) {
            this.logger.error(`Failed to decrypt file: ${error.message}`);
            throw new Error('File decryption failed - possibly corrupted or wrong key');
        }
    }

    /**
     * Encrypt file buffer (for small files in memory)
     * Use this for files < 10MB
     */
    encryptBuffer(buffer: Buffer, metadata?: any): {
        encrypted: Buffer;
        metadata: EncryptedFileMetadata;
    } {
        const key = this.getEncryptionKey();
        const iv = crypto.randomBytes(this.ivLength);
        
        const cipher = crypto.createCipheriv(this.algorithm, key, iv);
        
        const encrypted = Buffer.concat([
            cipher.update(buffer),
            cipher.final(),
        ]);

        const authTag = cipher.getAuthTag();

        const fileMetadata: EncryptedFileMetadata = {
            version: this.getCurrentKeyVersion(),
            algorithm: this.algorithm,
            iv: iv.toString('base64'),
            authTag: authTag.toString('base64'),
            originalName: metadata?.originalName || 'buffer',
            mimeType: metadata?.mimeType,
            size: buffer.length,
        };

        return { encrypted, metadata: fileMetadata };
    }

    /**
     * Decrypt file buffer
     */
    decryptBuffer(encrypted: Buffer, metadata: EncryptedFileMetadata): Buffer {
        const key = this.getEncryptionKey(metadata.version);
        const iv = Buffer.from(metadata.iv, 'base64');
        const authTag = Buffer.from(metadata.authTag, 'base64');

        const decipher = crypto.createDecipheriv(this.algorithm, key, iv);
        decipher.setAuthTag(authTag);

        try {
            return Buffer.concat([
                decipher.update(encrypted),
                decipher.final(),
            ]);
        } catch (error) {
            this.logger.error(`Failed to decrypt buffer: ${error.message}`);
            throw new Error('Buffer decryption failed');
        }
    }

    /**
     * CLIENT-SIDE: Generate encryption key pair for client
     * Client stores the private key, server never sees it
     */
    generateClientKeyPair(): {
        publicKey: string;
        privateKey: string;
        keyId: string;
    } {
        // Generate RSA key pair for hybrid encryption
        const { publicKey, privateKey } = crypto.generateKeyPairSync('rsa', {
            modulusLength: 2048,
            publicKeyEncoding: {
                type: 'spki',
                format: 'pem',
            },
            privateKeyEncoding: {
                type: 'pkcs8',
                format: 'pem',
            },
        });

        const keyId = crypto.randomBytes(16).toString('hex');

        return {
            publicKey,
            privateKey,
            keyId,
        };
    }

    /**
     * Save metadata to a .meta file
     */
    private async saveMetadata(
        filePath: string,
        metadata: EncryptedFileMetadata,
    ): Promise<void> {
        const metadataPath = `${filePath}.meta`;
        await fs.writeFile(metadataPath, JSON.stringify(metadata, null, 2));
    }

    /**
     * Load metadata from .meta file
     */
    private async loadMetadata(filePath: string): Promise<EncryptedFileMetadata> {
        const metadataPath = `${filePath}.meta`;
        try {
            const data = await fs.readFile(metadataPath, 'utf-8');
            return JSON.parse(data);
        } catch (error) {
            throw new Error(`Metadata file not found: ${metadataPath}`);
        }
    }

    /**
     * Get encryption key with version support
     */
    private getEncryptionKey(version?: number): Buffer {
        const keyVersion = version || this.getCurrentKeyVersion();
        const keyEnvVar = keyVersion === this.getCurrentKeyVersion() 
            ? 'ENCRYPTION_KEY'
            : `ENCRYPTION_KEY_V${keyVersion}`;

        const keyString = this.configService.get<string>(keyEnvVar);
        
        if (!keyString) {
            throw new Error(`Encryption key version ${keyVersion} not found`);
        }

        const key = Buffer.from(keyString, 'base64');
        
        if (key.length !== this.keyLength) {
            throw new Error(`Invalid key length for version ${keyVersion}`);
        }

        return key;
    }

    private getCurrentKeyVersion(): number {
        return parseInt(
            this.configService.get<string>('ENCRYPTION_KEY_VERSION') || '1',
            10,
        );
    }

    /**
     * Re-encrypt file with new key (for key rotation)
     */
    async reEncryptFile(
        filePath: string,
        tempPath: string,
    ): Promise<EncryptedFileMetadata> {
        // Load old metadata
        const oldMetadata = await this.loadMetadata(filePath);

        // Decrypt with old key
        await this.decryptFile(filePath, tempPath, oldMetadata);

        // Re-encrypt with new key
        const newMetadata = await this.encryptFile(
            tempPath,
            `${filePath}.new`,
            {
                originalName: oldMetadata.originalName,
                mimeType: oldMetadata.mimeType,
            },
        );

        // Replace old file with new one
        await fs.unlink(filePath);
        await fs.rename(`${filePath}.new`, filePath);

        // Clean up temp file
        await fs.unlink(tempPath);

        this.logger.log(`File re-encrypted: ${filePath}`);
        return newMetadata;
    }
}
