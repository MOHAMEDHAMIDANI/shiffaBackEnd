import { Injectable, Logger, OnApplicationBootstrap } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import { DataSource, EntityMetadata } from 'typeorm';
import { ColumnMetadata } from 'typeorm/metadata/ColumnMetadata';
import { KeyManagementService } from './key-management.service';
import { EncryptionArrayTransformer, EncryptionTransformer } from './encryption.transformer';
import { DATA_KEY_TAG } from './file-encryption.service';
import { MedicalDocumentEntity } from 'src/medical_document/entity/medical_document.entity';
import { FileAttachmentEntity } from 'src/chat_message/entity/file_attachment.entity';

export interface EncryptedColumnRef {
  table: string;
  column: string; // database column name
  idColumn: string;
  json: boolean; // json / jsonb column (value stored as a JSON string)
  jsonType?: 'json' | 'jsonb';
}

export interface EncryptionUsageReport {
  scannedAt: string;
  activeVersion: string;
  loadedVersions: string[];
  /** Key version → number of values / files that need it */
  usage: Record<string, number>;
  /** Versions in use whose key is NOT loaded → that data cannot be read */
  missingVersions: string[];
  columns: Array<{ table: string; column: string; versions: Record<string, number> }>;
  files: {
    /** Documents still encrypted directly with a master key (key version → count) */
    documentsOnMasterKey: Record<string, number>;
    /** Old single-blob documents (format 1) — their key version is inside encrypted metadata */
    legacyDocuments: number;
    /** Chat attachments still encrypted directly with a master key */
    chatFilesOnMasterKey: Record<string, number>;
    /** Files with their own data key (re-wrapped by a normal rotation) */
    filesWithDataKey: number;
    /** Invoice PDF copies stored by older versions (invoices render on demand; removed by the re-key job) */
    legacyInvoicePdfs: number;
  };
  /** Values / files still tied to a key other than the active one */
  notOnActiveKey: number;
  /** Files that must be re-keyed before an old master key could ever be removed */
  filesNeedingRekey: number;
}

const isEncTransformer = (t: any) =>
  t instanceof EncryptionTransformer || t instanceof EncryptionArrayTransformer;

/**
 * Finds every place encrypted data lives and which master-key version it
 * needs. Columns are discovered from the entity metadata (any column using
 * the encryption transformer), so new encrypted columns are covered
 * automatically — nothing to keep in sync by hand.
 */
@Injectable()
export class EncryptionUsageService implements OnApplicationBootstrap {
  private readonly logger = new Logger(EncryptionUsageService.name);
  private last: EncryptionUsageReport | null = null;

  constructor(
    @InjectDataSource() private readonly dataSource: DataSource,
    private readonly keys: KeyManagementService,
  ) {}

  get lastReport(): EncryptionUsageReport | null {
    return this.last;
  }

  /** Every encrypted column of every entity. */
  encryptedColumns(): EncryptedColumnRef[] {
    const out: EncryptedColumnRef[] = [];
    const seen = new Set<string>();
    for (const meta of this.dataSource.entityMetadatas) {
      if (meta.tableType === 'view' || meta.primaryColumns.length !== 1) continue;
      for (const col of meta.columns) {
        const tr = col.transformer;
        const encrypted = Array.isArray(tr) ? tr.some(isEncTransformer) : isEncTransformer(tr);
        if (!encrypted) continue;
        const key = `${meta.tableName}.${col.databaseName}`;
        if (seen.has(key)) continue;
        seen.add(key);
        out.push({
          table: meta.tableName,
          column: col.databaseName,
          idColumn: meta.primaryColumns[0].databaseName,
          json: col.type === 'json' || col.type === 'jsonb',
          jsonType: col.type === 'json' ? 'json' : col.type === 'jsonb' ? 'jsonb' : undefined,
        });
      }
    }
    return out.sort((a, b) => (a.table + a.column).localeCompare(b.table + b.column));
  }

  /** SQL expression giving the stored text of an encrypted column. */
  static valueExpr(c: Pick<EncryptedColumnRef, 'column' | 'json'>): string {
    return c.json ? `("${c.column}" #>> '{}')` : `"${c.column}"::text`;
  }

  /** SQL CASE mapping an encrypted text value to its key version ('v1', 'v2'…, or 'plain'). */
  static versionCase(expr: string): string {
    return `CASE
      WHEN ${expr} ~ '^[vV][0-9]+:' THEN lower(split_part(${expr}, ':', 1))
      WHEN ${expr} ~ '^[A-Za-z0-9+/]+={0,2}:[A-Za-z0-9+/]+={0,2}:' THEN 'v1'
      ELSE 'plain' END`;
  }

  private col(meta: EntityMetadata, prop: string): string {
    const c: ColumnMetadata | undefined = meta.findColumnWithPropertyName(prop);
    if (!c) throw new Error(`${meta.name}.${prop} not found`);
    return c.databaseName;
  }

  /** Documents / chat files and the key they need (cheap: two small tables). */
  async fileUsage(): Promise<EncryptionUsageReport['files'] & { wrapVersions: Record<string, number> }> {
    const doc = this.dataSource.getMetadata(MedicalDocumentEntity);
    const att = this.dataSource.getMetadata(FileAttachmentEntity);
    const fv = this.col(doc, 'formatVersion');
    const mkv = this.col(doc, 'manifestKeyVersion');
    const em = this.col(doc, 'encryptionMetadata');
    const url = this.col(doc, 'fileUrl');
    const aMeta = this.col(att, 'encryptionMetadata');
    const aEnc = this.col(att, 'isEncrypted');

    const documentsOnMasterKey: Record<string, number> = {};
    for (const r of await this.dataSource.query(
      `SELECT lower(COALESCE("${mkv}", 'v1')) AS v, count(*)::int AS n FROM "${doc.tableName}"
        WHERE "${fv}" = 2 AND COALESCE("${mkv}", 'v1') <> $1 GROUP BY 1`,
      [DATA_KEY_TAG],
    )) documentsOnMasterKey[r.v] = r.n;

    const [legacy] = await this.dataSource.query(
      `SELECT count(*)::int AS n FROM "${doc.tableName}"
        WHERE COALESCE("${fv}", 1) = 1 AND "${em}" IS NOT NULL AND "${url}" !~* '^https?://'`,
    );

    const chatFilesOnMasterKey: Record<string, number> = {};
    for (const r of await this.dataSource.query(
      `SELECT lower(COALESCE("${aMeta}"->>'versionTag', 'v1')) AS v, count(*)::int AS n FROM "${att.tableName}"
        WHERE "${aEnc}" = true AND "${aMeta}" IS NOT NULL AND "${aMeta}"->>'wrappedKey' IS NULL GROUP BY 1`,
    )) chatFilesOnMasterKey[r.v] = r.n;

    // Wrapped data keys inside chat metadata (documents' data_key is a normal encrypted column)
    const wrapVersions: Record<string, number> = {};
    const wk = `("${aMeta}"->>'wrappedKey')`;
    for (const r of await this.dataSource.query(
      `SELECT ${EncryptionUsageService.versionCase(wk)} AS v, count(*)::int AS n FROM "${att.tableName}"
        WHERE ${wk} IS NOT NULL GROUP BY 1`,
    )) wrapVersions[r.v] = r.n;

    const [dek] = await this.dataSource.query(
      `SELECT count(*)::int AS n FROM "${doc.tableName}" WHERE "${fv}" = 2 AND "${mkv}" = $1`,
      [DATA_KEY_TAG],
    );
    const filesWithDataKey = (dek?.n ?? 0) + Object.values(wrapVersions).reduce((a, b) => a + b, 0);
    const [inv] = await this.dataSource
      .query(`SELECT count(*)::int AS n FROM billing_invoice WHERE pdf_url IS NOT NULL`)
      .catch(() => [{ n: 0 }]);

    return {
      documentsOnMasterKey,
      legacyDocuments: legacy?.n ?? 0,
      chatFilesOnMasterKey,
      filesWithDataKey,
      legacyInvoicePdfs: inv?.n ?? 0,
      wrapVersions,
    };
  }

  /** Full report: every encrypted column + files. Columns are a full scan — run in the background. */
  async scan(): Promise<EncryptionUsageReport> {
    const usage: Record<string, number> = {};
    const add = (v: string, n: number) => {
      if (v === 'plain' || !n) return;
      usage[v] = (usage[v] ?? 0) + n;
    };

    const columns: EncryptionUsageReport['columns'] = [];
    for (const c of this.encryptedColumns()) {
      const expr = EncryptionUsageService.valueExpr(c);
      try {
        const rows = await this.dataSource.query(
          `SELECT ${EncryptionUsageService.versionCase(expr)} AS v, count(*)::int AS n
             FROM "${c.table}" WHERE "${c.column}" IS NOT NULL GROUP BY 1`,
        );
        const versions: Record<string, number> = {};
        for (const r of rows) {
          versions[r.v] = r.n;
          add(r.v, r.n);
        }
        columns.push({ table: c.table, column: c.column, versions });
      } catch (e: any) {
        this.logger.warn(`Skipped ${c.table}.${c.column}: ${e.message}`);
      }
    }

    const files = await this.fileUsage();
    for (const [v, n] of Object.entries(files.documentsOnMasterKey)) add(v, n);
    for (const [v, n] of Object.entries(files.chatFilesOnMasterKey)) add(v, n);
    for (const [v, n] of Object.entries(files.wrapVersions)) add(v, n);

    const active = this.keys.getActiveVersionTag();
    const loaded = this.keys.getLoadedVersionTags();
    const missingVersions = Object.keys(usage).filter((v) => !loaded.includes(v));
    const notOnActiveKey = Object.entries(usage)
      .filter(([v]) => v !== active)
      .reduce((a, [, n]) => a + n, 0);
    const filesNeedingRekey =
      Object.values(files.documentsOnMasterKey).reduce((a, b) => a + b, 0) +
      Object.values(files.chatFilesOnMasterKey).reduce((a, b) => a + b, 0) +
      files.legacyDocuments;

    const { wrapVersions: _w, ...fileSummary } = files;
    this.last = {
      scannedAt: new Date().toISOString(),
      activeVersion: active,
      loadedVersions: loaded,
      usage,
      missingVersions,
      columns,
      files: fileSummary,
      notOnActiveKey,
      filesNeedingRekey,
    };
    return this.last;
  }

  /**
   * Startup safety check.
   *  - Files (small tables, checked before the app accepts traffic): if a key
   *    version that documents need is not loaded, refuse to start — otherwise
   *    every such document would fail on first open.
   *  - All encrypted columns: scanned in the background; a missing key is
   *    logged as CRITICAL and shown in the admin key-rotation status.
   * ENCRYPTION_BOOT_CHECK = strict (default) | warn | off
   */
  async onApplicationBootstrap() {
    const mode = String(process.env.ENCRYPTION_BOOT_CHECK || 'strict').toLowerCase();
    if (mode === 'off') return;

    try {
      const files = await this.fileUsage();
      const needed = new Set([
        ...Object.keys(files.documentsOnMasterKey),
        ...Object.keys(files.chatFilesOnMasterKey),
        ...Object.keys(files.wrapVersions).filter((v) => v !== 'plain'),
      ]);
      const loaded = this.keys.getLoadedVersionTags();
      const missing = [...needed].filter((v) => !loaded.includes(v));
      if (missing.length) {
        const msg =
          `Encryption keys missing for stored files: ${missing.join(', ')}. ` +
          `Add ${missing.map((v) => `ENCRYPTION_KEY_${v.toUpperCase()}`).join(', ')} back to the environment ` +
          `(never delete or change an existing key). Set ENCRYPTION_BOOT_CHECK=warn to start anyway.`;
        if (mode === 'strict') throw new Error(msg);
        this.logger.error(`CRITICAL: ${msg}`);
      }
    } catch (e: any) {
      if (mode === 'strict' && /Encryption keys missing/.test(e.message)) throw e;
      this.logger.warn(`Encryption file check skipped: ${e.message}`);
    }

    // Columns: background, never blocks startup
    setTimeout(() => {
      this.scan()
        .then((r) => {
          if (r.missingVersions.length) {
            this.logger.error(
              `CRITICAL: encrypted data needs key version(s) ${r.missingVersions.join(', ')} which are not loaded — that data cannot be read.`,
            );
          } else {
            this.logger.log(
              `Encryption usage: ${JSON.stringify(r.usage)} (active ${r.activeVersion}; ${r.filesNeedingRekey} file(s) still on a master key)`,
            );
          }
        })
        .catch((e) => this.logger.warn(`Encryption usage scan failed: ${e.message}`));
    }, 15_000).unref?.();
  }
}
