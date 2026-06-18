// src/encryption/encryption.service.ts
import { Injectable, Logger } from '@nestjs/common';
import * as crypto from 'crypto';
import { KeyManagementService } from './key-management.service';

/**
 * Service providing AES-256-GCM encryption/decryption for sensitive database fields.
 * Includes key versioning support for rotation.
 */

@Injectable()
export class EncryptionService {
    private readonly logger = new Logger(EncryptionService.name);
    private readonly algorithm = 'aes-256-gcm';
    private readonly ivLength = 16; // 128 bits
    private readonly tagLength = 16; // 128 bits for GCM auth tag

    constructor(private readonly keyManagementService: KeyManagementService) {}

    /**
     * Encrypt plaintext data with the currently active key version
     * @param plaintext - String to encrypt
     * @returns Encrypted string in format: {activeVersionTag}:iv:authTag:encryptedData (all base64)
     */
    encrypt(plaintext: string): string {
        if (!plaintext) return plaintext;

        const iv = crypto.randomBytes(this.ivLength);
        const activeVersionTag = this.keyManagementService.getActiveVersionTag(); // e.g. "v2"
        const key = this.keyManagementService.getActiveKey();

        const cipher = crypto.createCipheriv(this.algorithm, key, iv);

        let encrypted = cipher.update(plaintext, 'utf8', 'base64');
        encrypted += cipher.final('base64');

        const authTag = cipher.getAuthTag();

        // Return v{version}:IV:authTag:encrypted (all base64)
        return `${activeVersionTag}:${iv.toString('base64')}:${authTag.toString('base64')}:${encrypted}`;
    }

    /**
     * Decrypt encrypted data with automatic key version detection
     * @param encryptedData - Encrypted string in format: vX:iv:authTag:encryptedData
     * @returns Decrypted plaintext string
     */
    decrypt(encryptedData: string): string {
        if (!encryptedData) return encryptedData;

        const parts = encryptedData.split(':');
        
        let versionTag: string;
        let ivBase64: string;
        let authTagBase64: string;
        let encrypted: string;

        // Determine if it has a valid prefix
        // We know our valid prefixes are "v1", "v2", etc.
        const firstPartLower = parts[0]?.toLowerCase() || '';
        const hasVersionPrefix = parts.length === 4 && firstPartLower.startsWith('v');

        if (hasVersionPrefix) {
            // Explicit format: vX:iv:authTag:encryptedData
            versionTag = firstPartLower;
            [, ivBase64, authTagBase64, encrypted] = parts;
        } else if (parts.length === 3) {
            // Legacy format: iv:authTag:encryptedData
            // Implicitly treat as V1
            versionTag = 'v1';
            [ivBase64, authTagBase64, encrypted] = parts;
        } else {
            throw new Error('Invalid encrypted data format');
        }

        const key = this.keyManagementService.getKeyByVersionTag(versionTag);

        const iv = Buffer.from(ivBase64, 'base64');
        const authTag = Buffer.from(authTagBase64, 'base64');

        const decipher = crypto.createDecipheriv(this.algorithm, key, iv);
        decipher.setAuthTag(authTag);

        try {
            let decrypted = decipher.update(encrypted, 'base64', 'utf8');
            decrypted += decipher.final('utf8');
            return decrypted;
        } catch (error) {
            this.logger.error(`Decryption failed for key version tag ${versionTag}. The key might be incorrect for this data.`);
            throw error;
        }
    }

    /**
     * Re-encrypt data with the currently active key version
     */
    reEncrypt(encryptedData: string): string {
        if (!encryptedData) return encryptedData;

        if (!this.needsReEncryption(encryptedData)) {
            return encryptedData; // Already using current key
        }

        const decrypted = this.decrypt(encryptedData);
        return this.encrypt(decrypted);
    }

    /**
     * Check if data needs re-encryption (using old key version)
     */
    needsReEncryption(encryptedData: string): boolean {
        if (!encryptedData) return false;

        const parts = encryptedData.split(':');
        const activeVersionTag = this.keyManagementService.getActiveVersionTag();

        const firstPartLower = parts[0]?.toLowerCase() || '';
        const hasVersionPrefix = parts.length === 4 && firstPartLower.startsWith('v');

        if (hasVersionPrefix) {
            return firstPartLower !== activeVersionTag;
        }
        
        // Legacy format without version prefix -> implicit v1
        return 'v1' !== activeVersionTag;
    }

    /**
     * Hash data (one-way, for passwords)
     */
    hash(data: string): string {
        return crypto.createHash('sha256').update(data).digest('hex');
    }
}