import { Injectable, Logger, OnApplicationBootstrap } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import { DataSource } from 'typeorm';
import { Readable } from 'stream';
import * as crypto from 'crypto';
import { PgBoss } from 'pg-boss';
import { InjectPgBoss } from 'src/common/pg-boss/pg-boss.module';
import { StorageService } from 'src/storage/storage.service';
import { MedicalDocumentEntity } from 'src/medical_document/entity/medical_document.entity';
import { FileAttachmentEntity } from 'src/chat_message/entity/file_attachment.entity';
import { DATA_KEY_TAG, FileEncryptionService } from './file-encryption.service';
import { ChunkManifest } from './chunk-manifest.interface';

const QUEUE = 'encryption-rekey-files';
const LOCK_ID = 8889;
/** Old single-blob copies kept after a v1 → v2 migration, as a rollback window */
const V1_ROLLBACK_DAYS = 30;

export interface RekeyResult {
  documents: number;
  legacyDocuments: number;
  chatFiles: number;
  orphanBlobsRemoved: number;
  /** Stored invoice PDFs removed (invoices are rendered on demand now) */
  legacyInvoicePdfsRemoved: number;
  failed: number;
  errors: string[];
}

/**
 * Moves stored files off the master keys: each file is re-encrypted with its
 * own random data key, which is then stored encrypted with the master key.
 * After this, a master-key rotation only re-wraps those data keys, and an old
 * master key can be retired once the usage report shows nothing needs it.
 *
 * Safe to stop and re-run: every file is written to a NEW object first,
 * verified, then the row is switched with an optimistic check, and only then
 * is the old object deleted.
 */
@Injectable()
export class FileRekeyService implements OnApplicationBootstrap {
  private readonly logger = new Logger(FileRekeyService.name);
  private running = false;
  private lastResult: (RekeyResult & { finishedAt: string }) | null = null;

  constructor(
    @InjectDataSource() private readonly dataSource: DataSource,
    private readonly files: FileEncryptionService,
    private readonly storage: StorageService,
    @InjectPgBoss() private readonly boss: PgBoss,
  ) {}

  get state() {
    return { running: this.running, lastResult: this.lastResult };
  }

  async onApplicationBootstrap() {
    await this.boss.createQueue(QUEUE);
    await this.boss.work(QUEUE, async () => {
      await this.run();
    });
  }

  /** Queue a background run (admin action). */
  async enqueue(): Promise<string | null> {
    return this.boss.send(QUEUE, {}, { singletonKey: QUEUE, retryLimit: 0 });
  }

  // ─────────────────────────────────────────────────────────────────────────

  async run(batchSize = 25): Promise<RekeyResult> {
    const [{ locked }] = await this.dataSource.query(`SELECT pg_try_advisory_lock(${LOCK_ID}) AS locked`);
    if (!locked) throw new Error('A file re-key run is already in progress.');
    this.running = true;
    const result: RekeyResult = {
      documents: 0,
      legacyDocuments: 0,
      chatFiles: 0,
      orphanBlobsRemoved: 0,
      legacyInvoicePdfsRemoved: 0,
      failed: 0,
      errors: [],
    };
    const failedIds = new Set<string>();
    const fail = (what: string, id: string, e: any) => {
      result.failed++;
      failedIds.add(id);
      const msg = `${what} ${id}: ${e?.message ?? e}`;
      result.errors.push(msg);
      this.logger.error(`Re-key failed — ${msg}`);
    };

    try {
      // 1) chunked documents still on a master key
      for (;;) {
        const ids = await this.pendingDocuments(batchSize, failedIds);
        if (!ids.length) break;
        for (const id of ids) {
          try {
            if (await this.rekeyDocument(id)) result.documents++;
          } catch (e) {
            fail('document', id, e);
          }
        }
      }
      // 2) old single-blob documents
      for (;;) {
        const ids = await this.pendingLegacyDocuments(batchSize, failedIds);
        if (!ids.length) break;
        for (const id of ids) {
          try {
            if (await this.rekeyLegacyDocument(id)) result.legacyDocuments++;
          } catch (e) {
            fail('legacy document', id, e);
          }
        }
      }
      // 3) chat attachments
      for (;;) {
        const ids = await this.pendingChatFiles(batchSize, failedIds);
        if (!ids.length) break;
        for (const id of ids) {
          try {
            if (await this.rekeyChatFile(id)) result.chatFiles++;
          } catch (e) {
            fail('chat file', id, e);
          }
        }
      }
      // 4) old single-blob copies left after migration (past the rollback window)
      result.orphanBlobsRemoved = await this.removeMigratedV1Blobs();
      // 5) invoice PDF copies stored by older versions (rendered on demand now)
      result.legacyInvoicePdfsRemoved = await this.removeLegacyInvoicePdfs();
    } finally {
      this.running = false;
      this.lastResult = { ...result, finishedAt: new Date().toISOString() };
      await this.dataSource.query(`SELECT pg_advisory_unlock(${LOCK_ID})`);
    }
    this.logger.log(`File re-key finished: ${JSON.stringify({ ...result, errors: result.errors.length })}`);
    return result;
  }

  // ─── pending lists ────────────────────────────────────────────────────────

  private docCols() {
    const m = this.dataSource.getMetadata(MedicalDocumentEntity);
    const c = (p: string) => m.findColumnWithPropertyName(p)!.databaseName;
    return {
      table: m.tableName,
      fv: c('formatVersion'),
      mkv: c('manifestKeyVersion'),
      em: c('encryptionMetadata'),
      url: c('fileUrl'),
      migratedAt: c('v1MigratedAt'),
    };
  }

  private async pendingDocuments(limit: number, skip: Set<string>): Promise<string[]> {
    const d = this.docCols();
    const rows = await this.dataSource.query(
      `SELECT id FROM "${d.table}" WHERE "${d.fv}" = 2 AND COALESCE("${d.mkv}", 'v1') <> $1
        AND NOT (id = ANY($2::uuid[])) ORDER BY id LIMIT $3`,
      [DATA_KEY_TAG, [...skip], limit],
    );
    return rows.map((r: any) => r.id);
  }

  private async pendingLegacyDocuments(limit: number, skip: Set<string>): Promise<string[]> {
    const d = this.docCols();
    const rows = await this.dataSource.query(
      `SELECT id FROM "${d.table}" WHERE COALESCE("${d.fv}", 1) = 1 AND "${d.em}" IS NOT NULL
        AND "${d.url}" !~* '^https?://' AND NOT (id = ANY($1::uuid[])) ORDER BY id LIMIT $2`,
      [[...skip], limit],
    );
    return rows.map((r: any) => r.id);
  }

  private async pendingChatFiles(limit: number, skip: Set<string>): Promise<string[]> {
    const m = this.dataSource.getMetadata(FileAttachmentEntity);
    const meta = m.findColumnWithPropertyName('encryptionMetadata')!.databaseName;
    const enc = m.findColumnWithPropertyName('isEncrypted')!.databaseName;
    const rows = await this.dataSource.query(
      `SELECT id FROM "${m.tableName}" WHERE "${enc}" = true AND "${meta}" IS NOT NULL
        AND "${meta}"->>'wrappedKey' IS NULL AND NOT (id = ANY($1::uuid[])) ORDER BY id LIMIT $2`,
      [[...skip], limit],
    );
    return rows.map((r: any) => r.id);
  }

  private loadDocument(id: string): Promise<MedicalDocumentEntity | null> {
    return this.dataSource
      .getRepository(MedicalDocumentEntity)
      .createQueryBuilder('doc')
      .addSelect(['doc.storagePath', 'doc.manifestIv', 'doc.manifestTag', 'doc.manifestKeyVersion', 'doc.dataKey', 'doc.encryptionMetadata'])
      .where('doc.id = :id', { id })
      .getOne();
  }

  // ─── chunked document ─────────────────────────────────────────────────────

  private async rekeyDocument(id: string): Promise<boolean> {
    const doc = await this.loadDocument(id);
    if (!doc || doc.formatVersion !== 2 || doc.manifestKeyVersion === DATA_KEY_TAG) return false;
    if (!doc.storagePath || !doc.manifestIv || !doc.manifestTag) throw new Error('missing storage fields');

    const oldPath = doc.storagePath;
    const encManifest = await this.storage.downloadFile('medoc', `${oldPath}.manifest.enc`);
    // Unknown (pre-column) key version: find the one that authenticates
    let oldTag = doc.manifestKeyVersion || '';
    let manifest: ChunkManifest | null = null;
    for (const v of oldTag ? [oldTag] : this.files.getLoadedKeyVersions()) {
      try {
        manifest = this.files.decryptManifest(encManifest, doc.manifestIv, doc.manifestTag, v);
        oldTag = v;
        break;
      } catch {
        /* not this key */
      }
    }
    if (!manifest) throw new Error('no loaded key opens this document');
    const oldKey = this.files.getKeyByVersionTag(manifest.keyVersionTag);
    const oldBaseIv = Buffer.from(manifest.baseIv, 'base64');

    // Decrypt chunk by chunk with the old key → re-encrypt with a new data key (bounded memory)
    const files = this.files;
    const storage = this.storage;
    const source = Readable.from(
      (async function* () {
        for (const c of manifest.chunks) {
          const ct = await storage.downloadFileRange('medoc', `${oldPath}.enc`, c.ciphertextOffset, c.ciphertextOffset + c.ciphertextLength - 1);
          yield files.decryptChunkAt(ct, c, oldBaseIv, oldKey);
        }
      })(),
    );
    const dataKey = this.files.createDataKey();
    const encStream = this.files.createChunkEncryptionStream(DATA_KEY_TAG, dataKey.key);
    let newManifest: ChunkManifest | null = null;
    encStream.on('manifest-ready', (m: ChunkManifest) => (newManifest = m));
    source.on('error', (e) => encStream.destroy(e));
    source.pipe(encStream);

    const newPath = `medoc/${crypto.randomUUID()}`;
    await this.storage.uploadExactStream('medoc', `${newPath}.enc`, encStream, 'application/octet-stream');
    const nm = newManifest as ChunkManifest | null;
    if (!nm || nm.originalSize !== manifest.originalSize) {
      await this.storage.deleteExactFile('medoc', `${newPath}.enc`).catch(() => undefined);
      throw new Error('re-encrypted size mismatch');
    }
    const m = this.files.encryptManifest(nm, DATA_KEY_TAG, dataKey.key);
    await this.storage.uploadExactBuffer('medoc', `${newPath}.manifest.enc`, m.encrypted, 'application/octet-stream');

    // Verify the new copy decrypts before switching
    try {
      const check = this.files.decryptManifest(
        await this.storage.downloadFile('medoc', `${newPath}.manifest.enc`),
        m.iv,
        m.tag,
        DATA_KEY_TAG,
        dataKey.key,
      );
      if (check.chunks.length) {
        const c0 = check.chunks[0];
        const ct = await this.storage.downloadFileRange('medoc', `${newPath}.enc`, c0.ciphertextOffset, c0.ciphertextOffset + c0.ciphertextLength - 1);
        this.files.decryptChunkAt(ct, c0, Buffer.from(check.baseIv, 'base64'), dataKey.key);
      }
    } catch (e) {
      await this.deleteObjects(newPath);
      throw new Error(`verification of the new copy failed: ${(e as Error).message}`);
    }

    const res = await this.dataSource
      .createQueryBuilder()
      .update(MedicalDocumentEntity)
      .set({ storagePath: newPath, manifestIv: m.iv, manifestTag: m.tag, manifestKeyVersion: DATA_KEY_TAG, dataKey: dataKey.stored } as any)
      .where('id = :id', { id })
      .andWhere(
        doc.manifestKeyVersion
          ? `${this.q(this.docCols().mkv)} = :old`
          : `${this.q(this.docCols().mkv)} IS NULL`,
        { old: doc.manifestKeyVersion },
      )
      .execute();
    if (!res.affected) {
      await this.deleteObjects(newPath); // changed meanwhile — keep the current version
      return false;
    }
    await this.deleteObjects(oldPath);
    return true;
  }

  // ─── single-blob (format 1) document ──────────────────────────────────────

  private async rekeyLegacyDocument(id: string): Promise<boolean> {
    const doc = await this.loadDocument(id);
    if (!doc || (doc.formatVersion ?? 1) !== 1 || !doc.encryptionMetadata || /^https?:\/\//i.test(doc.fileUrl)) return false;
    const meta = typeof doc.encryptionMetadata === 'string' ? JSON.parse(doc.encryptionMetadata) : doc.encryptionMetadata;
    const plain = this.files.decryptBuffer(await this.storage.downloadFile('medoc', doc.fileUrl), meta as any);

    const dataKey = this.files.createDataKey();
    const { ciphertext, manifest } = this.files.encryptBufferChunkedWithKey(plain, dataKey.key);
    const m = this.files.encryptManifest(manifest, DATA_KEY_TAG, dataKey.key);
    const newPath = `medoc/${crypto.randomUUID()}`;
    await this.storage.uploadExactBuffer('medoc', `${newPath}.enc`, ciphertext, 'application/octet-stream');
    await this.storage.uploadExactBuffer('medoc', `${newPath}.manifest.enc`, m.encrypted, 'application/octet-stream');

    const d = this.docCols();
    const res = await this.dataSource
      .createQueryBuilder()
      .update(MedicalDocumentEntity)
      .set({
        formatVersion: 2,
        storagePath: newPath,
        manifestIv: m.iv,
        manifestTag: m.tag,
        manifestKeyVersion: DATA_KEY_TAG,
        dataKey: dataKey.stored,
        v1MigratedAt: new Date(),
      } as any)
      .where('id = :id', { id })
      .andWhere(`COALESCE(${this.q(d.fv)}, 1) = 1`)
      .execute();
    if (!res.affected) {
      await this.deleteObjects(newPath);
      return false;
    }
    // The old blob is kept for the rollback window, then removed by removeMigratedV1Blobs()
    return true;
  }

  /** Old single-blob objects of documents migrated more than V1_ROLLBACK_DAYS ago. */
  private async removeMigratedV1Blobs(): Promise<number> {
    const d = this.docCols();
    const rows = await this.dataSource.query(
      `SELECT id, "${d.url}" AS url FROM "${d.table}"
        WHERE "${d.fv}" = 2 AND "${d.migratedAt}" IS NOT NULL
          AND "${d.migratedAt}" < now() - ($1 || ' days')::interval
          AND COALESCE("${d.url}", '') <> '' AND "${d.url}" !~* '^https?://'`,
      [String(V1_ROLLBACK_DAYS)],
    );
    let n = 0;
    for (const r of rows) {
      try {
        // Only if the converted copy is really in storage — otherwise the old
        // blob may be the last copy of this document.
        const doc = await this.loadDocument(r.id);
        const sp = doc?.storagePath;
        const converted =
          !!sp &&
          !!(await this.storage.headObject('medoc', `${sp}.enc`)) &&
          !!(await this.storage.headObject('medoc', `${sp}.manifest.enc`));
        if (!converted) {
          this.logger.warn(`Keeping old blob of ${r.id}: its converted copy is missing from storage`);
          continue;
        }
        await this.storage.deleteExactFile('medoc', r.url);
        await this.dataSource.query(`UPDATE "${d.table}" SET "${d.url}" = '' WHERE id = $1`, [r.id]);
        n++;
      } catch (e: any) {
        this.logger.warn(`Could not remove old blob of ${r.id}: ${e.message}`);
      }
    }
    return n;
  }

  /**
   * Invoice PDFs saved by older versions (some encrypted with a hard-coded
   * fallback secret). Invoices are rendered on demand now, so every stored
   * copy is deleted and its link cleared.
   */
  private async removeLegacyInvoicePdfs(): Promise<number> {
    const rows = await this.dataSource.query(
      `SELECT id, pdf_url FROM billing_invoice WHERE pdf_url IS NOT NULL`,
    );
    let n = 0;
    for (const r of rows) {
      try {
        const removal = String(r.pdf_url).startsWith('medoc:')
          ? this.storage.deleteExactFile('medoc', String(r.pdf_url).slice('medoc:'.length))
          : this.storage.deleteFromUrl('invoice', r.pdf_url);
        await removal.catch((e) =>
          this.logger.warn(`Old invoice PDF ${r.id} not removed from storage: ${e.message}`),
        );
        await this.dataSource.query(
          `UPDATE billing_invoice SET pdf_url = NULL WHERE id = $1 AND pdf_url = $2`,
          [r.id, r.pdf_url],
        );
        n++;
      } catch (e: any) {
        this.logger.warn(`Could not reset invoice PDF ${r.id}: ${e.message}`);
      }
    }
    return n;
  }

  // ─── chat attachment ──────────────────────────────────────────────────────

  private async rekeyChatFile(id: string): Promise<boolean> {
    const repo = this.dataSource.getRepository(FileAttachmentEntity);
    const row = await repo.findOne({ where: { id } });
    if (!row || !row.encryptionMetadata || (row.encryptionMetadata as any).wrappedKey) return false;
    const oldKeyPath = row.fileUrl;
    const oldIv = (row.encryptionMetadata as any).iv;
    const plain = this.files.decryptBuffer(await this.storage.downloadFile('medoc', oldKeyPath), row.encryptionMetadata as any);
    const { encrypted, metadata } = this.files.encryptBuffer(plain, {
      originalName: (row.encryptionMetadata as any).originalName ?? row.fileName,
      mimeType: (row.encryptionMetadata as any).mimeType ?? row.mimeType,
    });
    // sanity: the new copy decrypts
    if (!this.files.decryptBuffer(encrypted, metadata).equals(plain)) throw new Error('verification failed');

    const newPath = oldKeyPath.replace(/[^/]+$/, `${crypto.randomUUID()}.enc`);
    await this.storage.uploadExactBuffer('medoc', newPath, encrypted, 'application/octet-stream');

    const m = this.dataSource.getMetadata(FileAttachmentEntity);
    const metaCol = m.findColumnWithPropertyName('encryptionMetadata')!.databaseName;
    const res = await this.dataSource
      .createQueryBuilder()
      .update(FileAttachmentEntity)
      .set({ fileUrl: newPath, encryptionMetadata: metadata as any })
      .where('id = :id', { id })
      .andWhere(`${this.q(metaCol)}->>'iv' = :iv`, { iv: oldIv })
      .execute();
    if (!res.affected) {
      await this.storage.deleteExactFile('medoc', newPath).catch(() => undefined);
      return false;
    }
    await this.storage.deleteExactFile('medoc', oldKeyPath).catch((e) =>
      this.logger.warn(`Old chat file ${oldKeyPath} not removed: ${e.message}`),
    );
    return true;
  }

  // ─── helpers ──────────────────────────────────────────────────────────────

  private q(col: string) {
    return `"${col}"`;
  }

  private async deleteObjects(path: string) {
    for (const suffix of ['.enc', '.manifest.enc']) {
      await this.storage.deleteExactFile('medoc', `${path}${suffix}`).catch((e) =>
        this.logger.warn(`Could not delete ${path}${suffix}: ${e.message}`),
      );
    }
  }
}
