// src/encryption/encryption-transformer.factory.ts
import { EncryptionService } from './encryption.service';
import {
  EncryptionTransformer,
  EncryptionArrayTransformer,
} from './encryption.transformer';
import { ConfigService } from '@nestjs/config';
import * as dotenv from 'dotenv';
import * as path from 'path';

// Load .env file early (before NestJS app initialization)
dotenv.config({ path: path.resolve(process.cwd(), '.env') });

let encryptionTransformer: EncryptionTransformer | null = null;
let encryptionArrayTransformer: EncryptionArrayTransformer | null = null;

/**
 * Get a singleton instance of EncryptionTransformer
 * This is used in entity decorators where dependency injection isn't available
 */
export function getEncryptionTransformer(): EncryptionTransformer {
  if (!encryptionTransformer) {
    const configService = new ConfigService();
    const encryptionService = new EncryptionService(configService);
    encryptionTransformer = new EncryptionTransformer(encryptionService);
  }
  return encryptionTransformer;
}

/**
 * Get a singleton instance of EncryptionArrayTransformer
 * Used for array fields that need encryption — stores JSON-serialized encrypted text
 */
export function getEncryptionArrayTransformer(): EncryptionArrayTransformer {
  if (!encryptionArrayTransformer) {
    const configService = new ConfigService();
    const encryptionService = new EncryptionService(configService);
    encryptionArrayTransformer = new EncryptionArrayTransformer(
      encryptionService,
    );
  }
  return encryptionArrayTransformer;
}
