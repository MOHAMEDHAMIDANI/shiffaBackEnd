// src/encryption/encryption.transformer.ts
import { EncryptionService } from './encryption.service';
import { ValueTransformer } from 'typeorm';

export class EncryptionTransformer implements ValueTransformer {
  constructor(private encryptionService: EncryptionService) {}

  // Encrypt before saving to DB
  to(value: any): string | null {
    if (value === null || value === undefined) return value;
    // JSON columns pass objects/arrays — stringify them first
    const str = typeof value === 'string' ? value : JSON.stringify(value);
    return this.encryptionService.encrypt(str);
  }

  // Decrypt after reading from DB
  from(value: string): any {
    if (!value) return value;
    const decrypted = this.encryptionService.decrypt(value);
    // Try to parse back to object for JSON columns
    try {
      return JSON.parse(decrypted);
    } catch {
      return decrypted;
    }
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
    // Plain (never-encrypted) legacy JSON array: read it as-is.
    if (typeof value === 'string' && value.trim().startsWith('[')) {
      try {
        return JSON.parse(value);
      } catch {
        /* not JSON — fall through to decryption */
      }
    }
    // Encrypted value: a failure must NOT turn into [] — the next save would
    // overwrite the real data with an empty list. Let it surface instead.
    const decrypted = this.encryptionService.decrypt(value);
    const parsed = JSON.parse(decrypted);
    return Array.isArray(parsed) ? parsed : [];
  }
}
