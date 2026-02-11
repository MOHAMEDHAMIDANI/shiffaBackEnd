// src/encryption/encryption.transformer.ts
import { EncryptionService } from './encryption.service';
import { ValueTransformer } from 'typeorm';

export class EncryptionTransformer implements ValueTransformer {
  constructor(private encryptionService: EncryptionService) {}

  // Encrypt before saving to DB
  to(value: string): string {
    return value ? this.encryptionService.encrypt(value) : value;
  }

  // Decrypt after reading from DB
  from(value: string): string {
    return value ? this.encryptionService.decrypt(value) : value;
  }
}

/**
 * Transformer for encrypting array fields.
 * JSON-serializes the array before encryption, parses after decryption.
 * Stored in DB as encrypted text (not a PostgreSQL array).
 */
export class EncryptionArrayTransformer implements ValueTransformer {
  constructor(private encryptionService: EncryptionService) {}

  to(value: string[] | null): string | null {
    if (!value || !Array.isArray(value)) return null;
    const json = JSON.stringify(value);
    return this.encryptionService.encrypt(json);
  }

  from(value: string | null): string[] | null {
    if (!value) return [];
    try {
      const decrypted = this.encryptionService.decrypt(value);
      return JSON.parse(decrypted);
    } catch {
      return [];
    }
  }
}
