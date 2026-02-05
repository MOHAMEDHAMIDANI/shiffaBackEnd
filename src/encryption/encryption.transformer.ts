// src/encryption/encryption.transformer.ts
import { EncryptionService } from './encryption.service';
import { ValueTransformer } from 'typeorm';

export class EncryptionTransformer implements ValueTransformer {
    constructor(private encryptionService: EncryptionService) { }

    // Encrypt before saving to DB
    to(value: string): string {
        return value ? this.encryptionService.encrypt(value) : value;
    }

    // Decrypt after reading from DB
    from(value: string): string {
        return value ? this.encryptionService.decrypt(value) : value;
    }
}