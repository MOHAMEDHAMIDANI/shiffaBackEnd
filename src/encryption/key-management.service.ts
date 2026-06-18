import { Injectable, Logger, OnModuleInit } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';

@Injectable()
export class KeyManagementService implements OnModuleInit {
    private readonly logger = new Logger(KeyManagementService.name);
    
    // Store keys dynamically so we can support v3, v4, v100 without code changes
    private keys = new Map<string, Buffer>();
    private activeVersion: string;

    constructor(private readonly configService: ConfigService) {}

    onModuleInit() {
        this.validateAndLoadKeys();
    }

    private validateAndLoadKeys() {
        const activeVersionRaw = this.configService.get<string>('ENCRYPTION_KEY_ACTIVE_VERSION') || 'v1';
        this.activeVersion = activeVersionRaw.toLowerCase().trim();

        // Scan environment variables dynamically for any ENCRYPTION_KEY_V1, ENCRYPTION_KEY_V2, etc.
        for (const [key, value] of Object.entries(process.env)) {
            // Use regex to strictly match ENCRYPTION_KEY_V followed by numbers (e.g., V1, V2, V10)
            const match = key.match(/^ENCRYPTION_KEY_V(\d+)$/);
            if (match) {
                const versionTag = `v${match[1]}`; // e.g. 'v1', 'v2', 'v10'
                if (value) {
                    const keyBuffer = Buffer.from(value.trim(), 'base64');
                    if (keyBuffer.length !== 32) {
                        throw new Error(`${key} must be exactly 32 bytes (256 bits)`);
                    }
                    this.keys.set(versionTag, keyBuffer);
                }
            }
        }

        // Fallback for legacy configuration if no V-specific keys exist yet
        if (this.keys.size === 0) {
            const legacyKeyString = this.configService.get<string>('ENCRYPTION_KEY');
            if (legacyKeyString) {
                const legacyBuffer = Buffer.from(legacyKeyString.trim(), 'base64');
                if (legacyBuffer.length !== 32) {
                    throw new Error('ENCRYPTION_KEY (legacy) must be exactly 32 bytes (256 bits)');
                }
                this.keys.set('v1', legacyBuffer);
            } else {
                throw new Error('No ENCRYPTION_KEY_* found in environment variables');
            }
        }

        // Ensure the active version actually has a loaded key
        if (!this.keys.has(this.activeVersion)) {
            // Provide a graceful fallback to v1 if it exists so the app doesn't crash during rollout
            if (this.keys.has('v1')) {
                this.logger.warn(`ENCRYPTION_KEY_ACTIVE_VERSION is set to "${this.activeVersion}", but no corresponding key was found. Defaulting to v1!`);
                this.activeVersion = 'v1';
            } else {
                throw new Error(`ENCRYPTION_KEY_ACTIVE_VERSION is set to "${this.activeVersion}", but no corresponding key (e.g. ENCRYPTION_KEY_${this.activeVersion.toUpperCase()}) was found.`);
            }
        }

        this.logger.log(`KeyManagementService initialized. Loaded keys: [${Array.from(this.keys.keys()).join(', ')}]. Active Version: ${this.activeVersion}`);
    }

    /**
     * Get the currently active version tag (e.g. "v1", "v2", "v3")
     */
    getActiveVersionTag(): string {
        return this.activeVersion;
    }

    /**
     * Get the active key buffer for new encryptions
     */
    getActiveKey(): Buffer {
        return this.getKeyByVersionTag(this.activeVersion);
    }

    /**
     * Get a specific key buffer by its version tag
     */
    getKeyByVersionTag(versionTag: string): Buffer {
        const normalizedTag = versionTag.toLowerCase().trim();
        const key = this.keys.get(normalizedTag);
        
        if (!key) {
            throw new Error(`Unsupported encryption key version tag: ${versionTag}. Ensure ENCRYPTION_KEY_${versionTag.toUpperCase()} is provided in the environment.`);
        }
        
        return key;
    }
}
