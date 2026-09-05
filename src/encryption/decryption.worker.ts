import * as crypto from 'crypto';
import { ChunkMeta } from './chunk-manifest.interface';

export interface DecryptChunkArgs {
  chunkCiphertext: Uint8Array;
  chunkMeta: ChunkMeta;
  baseIv: Uint8Array;
  key: Uint8Array;
}

/**
 * Derives a deterministic, unique IV for each chunk by XOR-ing the last 4 bytes
 * of the base IV with the chunk index (big-endian). Safe for up to 2^32 chunks
 * per file. The base IV must be 12 bytes (standard GCM nonce length).
 */
function deriveChunkIv(baseIv: Uint8Array, chunkIndex: number): Buffer {
  const iv = Buffer.from(baseIv); // copy
  const idxBuf = Buffer.alloc(4);
  idxBuf.writeUInt32BE(chunkIndex, 0);
  for (let i = 0; i < 4; i++) {
    iv[8 + i] ^= idxBuf[i];
  }
  return iv;
}

export default function decryptChunkWorker(args: DecryptChunkArgs): Uint8Array {
  const { chunkCiphertext, chunkMeta, baseIv, key } = args;
  
  const chunkBuf = Buffer.from(chunkCiphertext);
  const tag = chunkBuf.subarray(chunkBuf.length - 16);
  const encrypted = chunkBuf.subarray(0, chunkBuf.length - 16);
  const iv = deriveChunkIv(baseIv, chunkMeta.index);
  
  const decipher = crypto.createDecipheriv('aes-256-gcm', Buffer.from(key), iv);
  decipher.setAuthTag(tag);
  
  return Buffer.concat([decipher.update(encrypted), decipher.final()]);
}
