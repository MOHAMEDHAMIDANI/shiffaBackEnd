// src/encryption/encryption.service.ts
import { Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import * as crypto from 'crypto';

interface KeyVersion {
    version: number;
    key: Buffer;
    createdAt: Date;
    active: boolean;
}

/**
 * Service providing AES-256-GCM encryption/decryption for sensitive database fields.
 * Includes key versioning support for rotation.
 */

@Injectable()
export class EncryptionService {
    private readonly logger = new Logger(EncryptionService.name);
    private readonly algorithm = 'aes-256-gcm';
    private readonly keyLength = 32; // 256 bits
    private readonly ivLength = 16; // 128 bits
    private readonly tagLength = 16; // 128 bits for GCM auth tag
    
    // Key versioning for rotation
    private keys: Map<number, KeyVersion> = new Map();
    private currentKeyVersion: number;

    constructor(private configService: ConfigService) {
        this.initializeKeys();
    }

    private initializeKeys() {
        // Get current encryption key from environment variable
        const keyString = this.configService.get<string>('ENCRYPTION_KEY');
        const keyVersion = parseInt(this.configService.get<string>('ENCRYPTION_KEY_VERSION') || '1', 10);

        if (!keyString) {
            throw new Error('ENCRYPTION_KEY must be set in environment variables');
        }

        const trimmedKey = keyString.trim();
        const key = Buffer.from(trimmedKey, 'base64');

        if (key.length !== this.keyLength) {
            throw new Error(`Encryption key must be ${this.keyLength} bytes (256 bits)`);
        }

        // Set current key
        this.keys.set(keyVersion, {
            version: keyVersion,
            key,
            createdAt: new Date(),
            active: true,
        });
        this.currentKeyVersion = keyVersion;

        // Load old keys for decryption of old data
        this.loadOldKeys();

        // Log key hash (first 8 chars of SHA256) for verification across environments
        const keyHash = crypto.createHash('sha256').update(trimmedKey).digest('hex').substring(0, 8);
        this.logger.log(`Encryption service initialized. Key version: ${keyVersion}. Key Hash: [${keyHash}]`);
    }

    private loadOldKeys() {
        // Load old keys from environment for decrypting legacy data
        // Format: ENCRYPTION_KEY_V1, ENCRYPTION_KEY_V2, etc.
        let version = 1;
        while (version < this.currentKeyVersion) {
            const oldKeyString = this.configService.get<string>(`ENCRYPTION_KEY_V${version}`);
            if (oldKeyString) {
                try {
                    const oldKey = Buffer.from(oldKeyString, 'base64');
                    if (oldKey.length === this.keyLength) {
                        this.keys.set(version, {
                            version,
                            key: oldKey,
                            createdAt: new Date(),
                            active: false,
                        });
                        this.logger.log(`Loaded legacy key version ${version}`);
                    }
                } catch (error) {
                    this.logger.warn(`Failed to load legacy key version ${version}`);
                }
            }
            version++;
        }
    }

    private getKey(version?: number): Buffer {
        const keyVersion = version || this.currentKeyVersion;
        const keyData = this.keys.get(keyVersion);
        
        if (!keyData) {
            throw new Error(`Encryption key version ${keyVersion} not found`);
        }
        
        return keyData.key;
    }

    /**
     * Encrypt plaintext data with key version
     * @param plaintext - String to encrypt
     * @returns Encrypted string in format: v{version}:iv:authTag:encryptedData (all base64)
     */
    encrypt(plaintext: string): string {
        if (!plaintext) return plaintext;

        // Generate random IV for each encryption
        const iv = crypto.randomBytes(this.ivLength);

        // Use current key version
        const key = this.getKey();

        // Create cipher
        const cipher = crypto.createCipheriv(this.algorithm, key, iv);

        // Encrypt
        let encrypted = cipher.update(plaintext, 'utf8', 'base64');
        encrypted += cipher.final('base64');

        // Get auth tag (GCM mode)
        const authTag = cipher.getAuthTag();

        // Return v{version}:IV:authTag:encrypted (all base64)
        return `v${this.currentKeyVersion}:${iv.toString('base64')}:${authTag.toString('base64')}:${encrypted}`;
    }

    /**
     * Decrypt encrypted data with automatic key version detection
     * @param encryptedData - Encrypted string in format: v{version}:iv:authTag:encryptedData
     * @returns Decrypted plaintext string
     */
    decrypt(encryptedData: string): string {
        if (!encryptedData) return encryptedData;

        // Split the encrypted data
        const parts = encryptedData.split(':');
        
        let version: number;
        let ivBase64: string;
        let authTagBase64: string;
        let encrypted: string;

        // Handle both old format (3 parts) and new format (4 parts with version)
        if (parts.length === 4 && parts[0].startsWith('v')) {
            // New format: v{version}:iv:authTag:encryptedData
            version = parseInt(parts[0].substring(1), 10);
            [, ivBase64, authTagBase64, encrypted] = parts;
        } else if (parts.length === 3) {
            // Old format: iv:authTag:encryptedData (assume version 1)
            version = 1;
            [ivBase64, authTagBase64, encrypted] = parts;
        } else {
            throw new Error('Invalid encrypted data format');
        }

        // Get the appropriate key version
        const key = this.getKey(version);

        // Convert from base64
        const iv = Buffer.from(ivBase64, 'base64');
        const authTag = Buffer.from(authTagBase64, 'base64');

        // Create decipher
        const decipher = crypto.createDecipheriv(this.algorithm, key, iv);
        decipher.setAuthTag(authTag);

        // Decrypt
        try {
            let decrypted = decipher.update(encrypted, 'base64', 'utf8');
            decrypted += decipher.final('utf8');
            return decrypted;
        } catch (error) {
            this.logger.error(`Decryption failed for key version ${version}. The ENCRYPTION_KEY might be incorrect for this data.`);
            throw error;
        }
    }

    /**
     * Re-encrypt data with the current key version
     * Used during key rotation
     */
    reEncrypt(encryptedData: string): string {
        if (!encryptedData) return encryptedData;

        // Check if already using current version
        const parts = encryptedData.split(':');
        if (parts.length === 4 && parts[0] === `v${this.currentKeyVersion}`) {
            return encryptedData; // Already using current key
        }

        // Decrypt with old key and re-encrypt with new key
        const decrypted = this.decrypt(encryptedData);
        return this.encrypt(decrypted);
    }

    /**
     * Check if data needs re-encryption (using old key version)
     */
    needsReEncryption(encryptedData: string): boolean {
        if (!encryptedData) return false;

        const parts = encryptedData.split(':');
        if (parts.length === 4 && parts[0].startsWith('v')) {
            const version = parseInt(parts[0].substring(1), 10);
            return version !== this.currentKeyVersion;
        }
        
        // Old format without version prefix
        return true;
    }

    /**
     * Generate a new encryption key (for key rotation)
     */
    static generateKey(): string {
        return crypto.randomBytes(32).toString('base64');
    }

    /**
     * Hash data (one-way, for passwords)
     */
    hash(data: string): string {
        return crypto.createHash('sha256').update(data).digest('hex');
    }

    /**
     * Get current key version
     */
    getCurrentKeyVersion(): number {
        return this.currentKeyVersion;
    }

    /**
     * Get all available key versions
     */
    getAvailableKeyVersions(): number[] {
        return Array.from(this.keys.keys()).sort();
    }
}