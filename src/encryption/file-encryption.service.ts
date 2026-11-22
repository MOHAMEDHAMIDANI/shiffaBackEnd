// src/encryption/file-encryption.service.ts
import { Injectable, Logger } from '@nestjs/common';
import * as crypto from 'crypto';
import * as fs from 'fs/promises';
import { createReadStream, createWriteStream } from 'fs';
import { Transform, TransformCallback } from 'stream';
import { pipeline } from 'stream/promises';
import { KeyManagementService } from './key-management.service';
import { EncryptionService } from './encryption.service';
import { ChunkManifest, ChunkMeta } from './chunk-manifest.interface';
import { join } from 'path';
const Piscina = require('piscina');
import type { DecryptChunkArgs } from './decryption.worker';

/**
 * Marker used instead of a master-key version when a file is encrypted with its
 * own random data key (envelope encryption). The data key itself is stored
 * encrypted with the master key (DB column or `wrappedKey`), so a master-key
 * rotation only re-wraps 32 bytes per file instead of re-encrypting the file.
 */
export const DATA_KEY_TAG = 'dek';

export interface EncryptedFileMetadata {
  versionTag: string; // master key version (v1, v2…) or 'dek'
  /** Data key encrypted with the master key ("vX:iv:tag:data"). Present when versionTag = 'dek'. */
  wrappedKey?: string;
  algorithm: string;
  iv: string;
  authTag: string;
  originalName: string;
  mimeType?: string;
  size: number;
  // Legacy support
  version?: number;
}

@Injectable()
export class FileEncryptionService {
  private readonly logger = new Logger(FileEncryptionService.name);
  private readonly algorithm = 'aes-256-gcm';
  private readonly ivLength = 16;
  private readonly CHUNK_SIZE = 1_048_576;
  private readonly pool: any;

  constructor(
    private readonly keyManagementService: KeyManagementService,
    private readonly encryptionService: EncryptionService,
  ) {
    this.pool = new Piscina({
      filename: join(
        __dirname,
        'decryption.worker' + (__filename.endsWith('.ts') ? '.ts' : '.js'),
      ),
    });
  }

  /** Returns the currently active encryption key version tag (e.g. 'v1', 'v2'). */
  getActiveKeyVersion(): string {
    return this.keyManagementService.getActiveVersionTag();
  }

  /** Master key versions currently loaded, active first. */
  getLoadedKeyVersions(): string[] {
    const active = this.keyManagementService.getActiveVersionTag();
    return [active, ...this.keyManagementService.getLoadedVersionTags().filter((v) => v !== active)];
  }

  /** Returns the raw key buffer for a given version tag. */
  getKeyByVersionTag(versionTag: string): Buffer {
    return this.keyManagementService.getKeyByVersionTag(versionTag);
  }

  // ─── Envelope encryption (per-file data keys) ──────────────────────────────

  /** A fresh random 256-bit data key for one file. `stored` = base64, to put in an encrypted column. */
  createDataKey(): { key: Buffer; stored: string } {
    const key = crypto.randomBytes(32);
    return { key, stored: key.toString('base64') };
  }

  /** Data key from its stored base64 form (the encrypted column already decrypted it). */
  dataKeyFromStored(stored: string): Buffer {
    const key = Buffer.from(String(stored ?? ''), 'base64');
    if (key.length !== 32) throw new Error('Invalid file data key');
    return key;
  }

  /** Data key → master-key-encrypted string ("vX:…"), for places without an encrypted column. */
  wrapDataKey(key: Buffer): string {
    return this.encryptionService.encrypt(key.toString('base64'));
  }

  unwrapDataKey(wrapped: string): Buffer {
    return this.dataKeyFromStored(this.encryptionService.decrypt(wrapped));
  }

  // ─── Chunked encryption (v2 format) ────────────────────────────────────────

  /**
   * Derives a deterministic, unique IV for each chunk by XOR-ing the last 4 bytes
   * of the base IV with the chunk index (big-endian). Safe for up to 2^32 chunks
   * per file. The base IV must be 12 bytes (standard GCM nonce length).
   */
  private deriveChunkIv(baseIv: Buffer, chunkIndex: number): Buffer {
    const iv = Buffer.from(baseIv); // copy — do not mutate the original
    const idxBuf = Buffer.alloc(4);
    idxBuf.writeUInt32BE(chunkIndex, 0);
    for (let i = 0; i < 4; i++) {
      iv[8 + i] ^= idxBuf[i];
    }
    return iv;
  }

  /**
   * Encrypts a full plaintext buffer as independent 1 MB chunks using AES-256-GCM.
   * Returns the concatenated ciphertext (ready to upload as .enc) and the manifest
   * (to be encrypted separately and uploaded as .manifest.enc).
   *
   * Each chunk's ciphertext has the 16-byte GCM auth tag appended at the end so it
   * can be decrypted independently by `decryptChunkAt()`.
   */
  encryptBufferChunked(
    plaintext: Buffer,
    keyVersionTag: string,
  ): { ciphertext: Buffer; manifest: ChunkManifest } {
    return this.encryptBufferChunkedWithKey(
      plaintext,
      this.keyManagementService.getKeyByVersionTag(keyVersionTag),
      keyVersionTag,
    );
  }

  /** Same as encryptBufferChunked, with an explicit key (e.g. a file data key → tag 'dek'). */
  encryptBufferChunkedWithKey(
    plaintext: Buffer,
    key: Buffer,
    keyVersionTag: string = DATA_KEY_TAG,
  ): { ciphertext: Buffer; manifest: ChunkManifest } {
    const baseIv = crypto.randomBytes(12); // 12-byte GCM nonce
    const chunkCount = Math.ceil(plaintext.length / this.CHUNK_SIZE);
    const chunkMetas: ChunkMeta[] = [];
    const parts: Buffer[] = [];
    let offset = 0;

    for (let i = 0; i < chunkCount; i++) {
      const start = i * this.CHUNK_SIZE;
      const end = Math.min(start + this.CHUNK_SIZE, plaintext.length);
      const plainChunk = plaintext.subarray(start, end);

      const iv = this.deriveChunkIv(baseIv, i);
      const cipher = crypto.createCipheriv('aes-256-gcm', key, iv);
      const encrypted = Buffer.concat([
        cipher.update(plainChunk),
        cipher.final(),
      ]);
      const authTag = cipher.getAuthTag(); // only available after final()

      // Append auth tag inline so the chunk is self-contained for ranged decryption.
      const combined = Buffer.concat([encrypted, authTag]);
      parts.push(combined);

      chunkMetas.push({
        index: i,
        ciphertextOffset: offset,
        ciphertextLength: combined.length,
        authTag: authTag.toString('base64'),
      });
      offset += combined.length;
    }

    const manifest: ChunkManifest = {
      version: 2,
      chunkSize: this.CHUNK_SIZE,
      originalSize: plaintext.length,
      chunkCount,
      keyVersionTag,
      baseIv: baseIv.toString('base64'),
      chunks: chunkMetas,
    };

    return { ciphertext: Buffer.concat(parts), manifest };
  }

  /**
   * Creates a Transform stream that chunks incoming bytes into 1MB blocks,
   * encrypts them, appends the auth tag, and emits the ciphertext downstream.
   * On finish (`_flush`), it emits a 'manifest-ready' event containing the ChunkManifest.
   */
  createChunkEncryptionStream(keyVersionTag: string, explicitKey?: Buffer): Transform {
    const key = explicitKey ?? this.keyManagementService.getKeyByVersionTag(keyVersionTag);
    const baseIv = crypto.randomBytes(12);
    const chunkSize = this.CHUNK_SIZE;
    const chunkMetas: ChunkMeta[] = [];

    let buffer = Buffer.alloc(0);
    let chunkIndex = 0;
    let offset = 0; // cumulative ciphertext offset
    let originalSize = 0;

    const deriveIv = this.deriveChunkIv.bind(this);

    return new Transform({
      transform(chunk: Buffer, encoding: string, callback: TransformCallback) {
        buffer = Buffer.concat([buffer, chunk]);
        originalSize += chunk.length;

        try {
          while (buffer.length >= chunkSize) {
            const plainChunk = buffer.subarray(0, chunkSize);
            buffer = buffer.subarray(chunkSize);

            const iv = deriveIv(baseIv, chunkIndex);
            const cipher = crypto.createCipheriv('aes-256-gcm', key, iv);
            const encrypted = Buffer.concat([
              cipher.update(plainChunk),
              cipher.final(),
            ]);
            const authTag = cipher.getAuthTag();
            const combined = Buffer.concat([encrypted, authTag]);

            chunkMetas.push({
              index: chunkIndex,
              ciphertextOffset: offset,
              ciphertextLength: combined.length,
              authTag: authTag.toString('base64'),
            });

            offset += combined.length;
            chunkIndex++;
            this.push(combined);
          }
          callback();
        } catch (err) {
          callback(err as Error);
        }
      },
      flush(callback: TransformCallback) {
        try {
          // Process any remaining bytes
          if (buffer.length > 0) {
            const iv = deriveIv(baseIv, chunkIndex);
            const cipher = crypto.createCipheriv('aes-256-gcm', key, iv);
            const encrypted = Buffer.concat([
              cipher.update(buffer),
              cipher.final(),
            ]);
            const authTag = cipher.getAuthTag();
            const combined = Buffer.concat([encrypted, authTag]);

            chunkMetas.push({
              index: chunkIndex,
              ciphertextOffset: offset,
              ciphertextLength: combined.length,
              authTag: authTag.toString('base64'),
            });

            chunkIndex++;
            this.push(combined);
          }

          const manifest: ChunkManifest = {
            version: 2,
            chunkSize,
            originalSize,
            chunkCount: chunkIndex,
            keyVersionTag,
            baseIv: baseIv.toString('base64'),
            chunks: chunkMetas,
          };

          this.emit('manifest-ready', manifest);
          callback();
        } catch (err) {
          callback(err as Error);
        }
      },
    });
  }

  /**
   * Decrypts a single chunk given:
   *  - chunkCiphertext: the raw bytes for that chunk fetched from Supabase (ciphertext + 16-byte tag appended)
   *  - chunkMeta: the ChunkMeta entry from the manifest
   *  - baseIv: the base IV from the manifest (12 bytes)
   *  - key: the AES key buffer
   * Returns the plaintext for that chunk.
   */
  decryptChunkAt(
    chunkCiphertext: Buffer,
    chunkMeta: ChunkMeta,
    baseIv: Buffer,
    key: Buffer,
  ): Buffer {
    const tag = chunkCiphertext.subarray(chunkCiphertext.length - 16);
    const encrypted = chunkCiphertext.subarray(0, chunkCiphertext.length - 16);
    const iv = this.deriveChunkIv(baseIv, chunkMeta.index);

    const decipher = crypto.createDecipheriv('aes-256-gcm', key, iv);
    decipher.setAuthTag(tag);
    try {
      return Buffer.concat([decipher.update(encrypted), decipher.final()]);
    } catch (error: any) {
      this.logger.error(
        `Chunk ${chunkMeta.index} decryption failed: ${error.message}`,
      );
      throw new Error(
        `Chunk ${chunkMeta.index} decryption failed — data may be corrupted`,
      );
    }
  }

  /**
   * Decrypts a single chunk using a worker thread to avoid blocking the main event loop.
   */
  async decryptChunkAtAsync(
    chunkCiphertext: Buffer,
    chunkMeta: ChunkMeta,
    baseIv: Buffer,
    key: Buffer,
  ): Promise<Buffer> {
    try {
      // Pass the raw Uint8Array buffers directly to Piscina (avoids structured cloning overhead of Buffer class instances across some Node versions)
      const args: DecryptChunkArgs = {
        chunkCiphertext: new Uint8Array(chunkCiphertext),
        chunkMeta,
        baseIv: new Uint8Array(baseIv),
        key: new Uint8Array(key),
      };

      const result = await this.pool.run(args);
      return Buffer.from(result);
    } catch (error: any) {
      this.logger.error(
        `Chunk ${chunkMeta.index} async decryption failed: ${error.message}`,
      );
      throw new Error(
        `Chunk ${chunkMeta.index} async decryption failed — data may be corrupted`,
      );
    }
  }

  /**
   * Encrypts the manifest JSON using a single-shot AES-256-GCM call (same as encryptBuffer).
   * Returns the encrypted buffer plus the IV and auth tag needed to decrypt it,
   * which are stored in the DB row (manifestIv / manifestTag columns).
   */
  encryptManifest(
    manifest: ChunkManifest,
    keyVersionTag: string,
    explicitKey?: Buffer,
  ): { encrypted: Buffer; iv: string; tag: string } {
    const key = explicitKey ?? this.keyManagementService.getKeyByVersionTag(keyVersionTag);
    const iv = crypto.randomBytes(this.ivLength);
    const cipher = crypto.createCipheriv(this.algorithm, key, iv);
    const plaintext = Buffer.from(JSON.stringify(manifest));
    const encrypted = Buffer.concat([cipher.update(plaintext), cipher.final()]);
    const tag = cipher.getAuthTag();
    return {
      encrypted,
      iv: iv.toString('base64'),
      tag: tag.toString('base64'),
    };
  }

  /**
   * Decrypts an encrypted manifest. `iv` and `tag` come from the DB row.
   */
  decryptManifest(
    encrypted: Buffer,
    iv: string,
    tag: string,
    keyVersionTag: string,
    explicitKey?: Buffer,
  ): ChunkManifest {
    const key = explicitKey ?? this.keyManagementService.getKeyByVersionTag(keyVersionTag);
    const decipher = crypto.createDecipheriv(
      'aes-256-gcm',
      key,
      Buffer.from(iv, 'base64'),
    );
    decipher.setAuthTag(Buffer.from(tag, 'base64'));
    const plaintext = Buffer.concat([
      decipher.update(encrypted),
      decipher.final(),
    ]);
    return JSON.parse(plaintext.toString('utf8')) as ChunkManifest;
  }

  /**
   * CLIENT-SIDE ENCRYPTION: Encrypt file in chunks (streaming)
   * This is suitable for large files and provides better memory efficiency
   */
  async encryptFile(
    inputPath: string,
    outputPath: string,
    metadata?: { originalName?: string; mimeType?: string },
  ): Promise<EncryptedFileMetadata> {
    const key = this.keyManagementService.getActiveKey();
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
      versionTag: this.keyManagementService.getActiveVersionTag(),
      algorithm: this.algorithm,
      iv: iv.toString('base64'),
      authTag: authTag.toString('base64'),
      originalName:
        metadata?.originalName || inputPath.split('/').pop() || 'file',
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
    const fileMetadata = metadata || (await this.loadMetadata(inputPath));

    const key = this.getEncryptionKeyFromMetadata(fileMetadata);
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
      throw new Error(
        'File decryption failed - possibly corrupted or wrong key',
      );
    }
  }

  /**
   * Encrypt file buffer (for small files in memory)
   * Use this for files < 10MB
   */
  encryptBuffer(
    buffer: Buffer,
    metadata?: any,
  ): {
    encrypted: Buffer;
    metadata: EncryptedFileMetadata;
  } {
    // Own data key per file, wrapped with the master key (rotation = re-wrap only)
    const { key } = this.createDataKey();
    const iv = crypto.randomBytes(this.ivLength);

    const cipher = crypto.createCipheriv(this.algorithm, key, iv);

    const encrypted = Buffer.concat([cipher.update(buffer), cipher.final()]);

    const authTag = cipher.getAuthTag();

    const fileMetadata: EncryptedFileMetadata = {
      versionTag: DATA_KEY_TAG,
      wrappedKey: this.wrapDataKey(key),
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
    const key = this.getEncryptionKeyFromMetadata(metadata);
    const iv = Buffer.from(metadata.iv, 'base64');
    const authTag = Buffer.from(metadata.authTag, 'base64');

    const decipher = crypto.createDecipheriv(this.algorithm, key, iv);
    decipher.setAuthTag(authTag);

    try {
      return Buffer.concat([decipher.update(encrypted), decipher.final()]);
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
   * Get encryption key supporting both legacy version numbers and new version tags
   */
  private getEncryptionKeyFromMetadata(
    metadata: EncryptedFileMetadata,
  ): Buffer {
    if (metadata.versionTag === DATA_KEY_TAG || metadata.wrappedKey) {
      if (!metadata.wrappedKey) throw new Error('File data key is missing');
      return this.unwrapDataKey(metadata.wrappedKey);
    }

    let versionTag = metadata.versionTag;

    // Handle legacy metadata where version was a number (e.g. 1)
    if (!versionTag && metadata.version !== undefined) {
      versionTag = `v${metadata.version}`;
    }

    if (!versionTag) {
      // Default legacy fallback
      versionTag = 'v1';
    }

    return this.keyManagementService.getKeyByVersionTag(versionTag);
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
    const newMetadata = await this.encryptFile(tempPath, `${filePath}.new`, {
      originalName: oldMetadata.originalName,
      mimeType: oldMetadata.mimeType,
    });

    // Replace old file with new one
    await fs.unlink(filePath);
    await fs.rename(`${filePath}.new`, filePath);

    // Clean up temp file
    await fs.unlink(tempPath);

    this.logger.log(`File re-encrypted: ${filePath}`);
    return newMetadata;
  }
}
