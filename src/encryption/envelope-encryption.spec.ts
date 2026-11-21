// The service starts a worker-thread pool for async chunk decryption; these
// tests only use the synchronous paths, so stub the pool out.
jest.mock('piscina', () => jest.fn().mockImplementation(() => ({ run: jest.fn() })));

import * as crypto from 'crypto';
import { ConfigService } from '@nestjs/config';
import { KeyManagementService } from './key-management.service';
import { EncryptionService } from './encryption.service';
import { DATA_KEY_TAG, FileEncryptionService } from './file-encryption.service';
import { EncryptionArrayTransformer } from './encryption.transformer';

const K1 = crypto.randomBytes(32).toString('base64');
const K2 = crypto.randomBytes(32).toString('base64');

/** Fresh services with exactly these keys loaded (never the real .env keys). */
function boot(env: Record<string, string>) {
  for (const k of Object.keys(process.env)) if (k.startsWith('ENCRYPTION_KEY')) delete process.env[k];
  Object.assign(process.env, env);
  const km = new KeyManagementService(new ConfigService());
  km.onModuleInit();
  const enc = new EncryptionService(km);
  const files = new FileEncryptionService(km, enc);
  return { km, enc, files };
}

describe('Envelope encryption (per-file data keys)', () => {
  const saved = { ...process.env };
  afterAll(() => {
    for (const k of Object.keys(process.env)) if (k.startsWith('ENCRYPTION_KEY')) delete process.env[k];
    Object.assign(process.env, saved);
  });

  it('small files: own data key, survive a master rotation and removal of the old key', () => {
    let s = boot({ ENCRYPTION_KEY_V1: K1, ENCRYPTION_KEY_ACTIVE_VERSION: 'v1' });
    const plain = Buffer.from('ordonnance confidentielle');
    const { encrypted, metadata } = s.files.encryptBuffer(plain, { originalName: 'x.pdf' });
    expect(metadata.versionTag).toBe(DATA_KEY_TAG);
    expect(metadata.wrappedKey?.startsWith('v1:')).toBe(true);

    // rotate: v2 active, re-wrap only the 32-byte data key
    s = boot({ ENCRYPTION_KEY_V1: K1, ENCRYPTION_KEY_V2: K2, ENCRYPTION_KEY_ACTIVE_VERSION: 'v2' });
    const rewrapped = { ...metadata, wrappedKey: s.enc.reEncrypt(metadata.wrappedKey!) };
    expect(rewrapped.wrappedKey.startsWith('v2:')).toBe(true);

    // v1 removed: file bytes untouched, still readable
    s = boot({ ENCRYPTION_KEY_V2: K2, ENCRYPTION_KEY_ACTIVE_VERSION: 'v2' });
    expect(s.files.decryptBuffer(encrypted, rewrapped).equals(plain)).toBe(true);
    // …while the un-rewrapped copy would be lost — that's what the rotation is for
    expect(() => s.files.decryptBuffer(encrypted, metadata)).toThrow();
  });

  it('chunked documents with a data key round-trip, independent of the master key', () => {
    const s = boot({ ENCRYPTION_KEY_V1: K1, ENCRYPTION_KEY_ACTIVE_VERSION: 'v1' });
    const doc = crypto.randomBytes(2_500_000); // 3 chunks
    const dk = s.files.createDataKey();
    const { ciphertext, manifest } = s.files.encryptBufferChunkedWithKey(doc, dk.key);
    expect(manifest.keyVersionTag).toBe(DATA_KEY_TAG);
    const m = s.files.encryptManifest(manifest, DATA_KEY_TAG, dk.key);

    // Only the stored data key is needed — no master key involved for the file
    const key = s.files.dataKeyFromStored(dk.stored);
    const mf = s.files.decryptManifest(m.encrypted, m.iv, m.tag, DATA_KEY_TAG, key);
    const base = Buffer.from(mf.baseIv, 'base64');
    const out = Buffer.concat(
      mf.chunks.map((c) =>
        s.files.decryptChunkAt(ciphertext.subarray(c.ciphertextOffset, c.ciphertextOffset + c.ciphertextLength), c, base, key),
      ),
    );
    expect(out.equals(doc)).toBe(true);
  });

  it('old master-key files stay readable while their key is loaded', () => {
    let s = boot({ ENCRYPTION_KEY_V1: K1, ENCRYPTION_KEY_ACTIVE_VERSION: 'v1' });
    const doc = Buffer.from('legacy chunked file');
    const { ciphertext, manifest } = s.files.encryptBufferChunked(doc, 'v1');
    s = boot({ ENCRYPTION_KEY_V1: K1, ENCRYPTION_KEY_V2: K2, ENCRYPTION_KEY_ACTIVE_VERSION: 'v2' });
    const c = manifest.chunks[0];
    const out = s.files.decryptChunkAt(ciphertext, c, Buffer.from(manifest.baseIv, 'base64'), s.files.getKeyByVersionTag('v1'));
    expect(out.equals(doc)).toBe(true);
  });

  it('encrypted list fields fail loudly instead of silently becoming []', () => {
    const s = boot({ ENCRYPTION_KEY_V1: K1, ENCRYPTION_KEY_ACTIVE_VERSION: 'v1' });
    const t = new EncryptionArrayTransformer(s.enc);
    const stored = t.to(['a', 'b'])!;
    expect(t.from(stored)).toEqual(['a', 'b']);
    // plain legacy JSON arrays are still read
    expect(t.from('["x"]')).toEqual(['x']);
    // value encrypted with a key we don't have → error, not []
    const other = boot({ ENCRYPTION_KEY_V1: K2, ENCRYPTION_KEY_ACTIVE_VERSION: 'v1' });
    expect(() => new EncryptionArrayTransformer(other.enc).from(stored)).toThrow();
  });
});
