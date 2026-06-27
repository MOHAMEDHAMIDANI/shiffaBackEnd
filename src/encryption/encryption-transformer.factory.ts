// src/encryption/encryption-transformer.factory.ts
import { EncryptionService } from './encryption.service';
import {
  EncryptionTransformer,
  EncryptionArrayTransformer,
} from './encryption.transformer';
import { ConfigService } from '@nestjs/config';
import { KeyManagementService } from './key-management.service';
import * as dotenv from 'dotenv';
import * as path from 'path';

// Load .env file early (before NestJS app initialization)
dotenv.config({ path: path.resolve(process.cwd(), '.env') });

let encryptionTransformer: EncryptionTransformer | null = null;
let encryptionArrayTransformer: EncryptionArrayTransformer | null = null;

function createEncryptionService(): EncryptionService {
  const configService = new ConfigService();
  const keyManagementService = new KeyManagementService(configService);
  // Ensure keys are validated and loaded since we are bypassing NestJS DI lifecycle here
  keyManagementService.onModuleInit();
  return new EncryptionService(keyManagementService);
}

/**
 * Get a singleton instance of EncryptionTransformer
 * This is used in entity decorators where dependency injection isn't available
 */
export function getEncryptionTransformer(): EncryptionTransformer {
  if (!encryptionTransformer) {
    encryptionTransformer = new EncryptionTransformer(
      createEncryptionService(),
    );
  }
  return encryptionTransformer;
}

/**
 * Get a singleton instance of EncryptionArrayTransformer
 * Used for array fields that need encryption — stores JSON-serialized encrypted text
 */
export function getEncryptionArrayTransformer(): EncryptionArrayTransformer {
  if (!encryptionArrayTransformer) {
    encryptionArrayTransformer = new EncryptionArrayTransformer(
      createEncryptionService(),
    );
  }
  return encryptionArrayTransformer;
}
