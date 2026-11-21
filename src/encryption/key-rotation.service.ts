import { Injectable, Logger, OnApplicationBootstrap, Inject } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import { DataSource } from 'typeorm';
import { EncryptionService } from './encryption.service';
import { InjectPgBoss } from 'src/common/pg-boss/pg-boss.module';
import { PgBoss } from 'pg-boss';
import { CACHE_MANAGER } from '@nestjs/cache-manager';
import { Cache } from 'cache-manager';
import { EncryptedColumnRef, EncryptionUsageReport, EncryptionUsageService } from './encryption-usage.service';
import { FileRekeyService } from './file-rekey.service';
import { FileAttachmentEntity } from 'src/chat_message/entity/file_attachment.entity';

export interface RotationSummary {
  table: string;
  wouldRotate: number;
  wouldSkip: number;
  wouldFail: number;
}

export interface RotationOptions {
  dryRun?: boolean;
  batchSize?: number;
  batchDelayMs?: number;
  clearCursors?: boolean;
}

/**
 * Re-encrypts every encrypted value that still uses an older master key with
 * the active one. Covers:
 *  - every column using the encryption transformer (discovered from the
 *    entity metadata — new encrypted columns are included automatically),
 *    which includes each document's own data key (medical_document.data_key);
 *  - the wrapped data keys of encrypted chat files (file_attachment metadata).
 * Files themselves are moved off master keys by FileRekeyService.
 */
@Injectable()
export class KeyRotationService implements OnApplicationBootstrap {
  private readonly logger = new Logger(KeyRotationService.name);
  private isRotationInProgress = false;

  constructor(
    @InjectDataSource() private dataSource: DataSource,
    private encryptionService: EncryptionService,
    private usage: EncryptionUsageService,
    private rekey: FileRekeyService,
    @InjectPgBoss() private readonly boss: PgBoss,
    @Inject(CACHE_MANAGER) private cacheManager: Cache,
  ) {}

  private getTableGroups(): Map<string, EncryptedColumnRef[]> {
    const groups = new Map<string, EncryptedColumnRef[]>();
    for (const col of this.usage.encryptedColumns()) {
      if (!groups.has(col.table)) groups.set(col.table, []);
      groups.get(col.table)!.push(col);
    }
    return groups;
  }

  private sleep(ms: number): Promise<void> {
    return new Promise((resolve) => setTimeout(resolve, ms));
  }

  /** Stored text of an encrypted value (json/jsonb columns hold a JSON string). */
  private storedText(raw: any): string | null {
    if (raw === null || raw === undefined) return null;
    return typeof raw === 'string' ? raw : null;
  }

  async rotateEncryptionKeys(options: RotationOptions = {}): Promise<{
    success: boolean;
    summary: RotationSummary[];
    errors: string[];
  }> {
    const { dryRun = false, batchSize = 100, batchDelayMs = 50, clearCursors = false } = options;

    if (this.isRotationInProgress) throw new Error('A key rotation job is already in progress.');

    const lockId = 8888;
    const lockResult = await this.dataSource.query(`SELECT pg_try_advisory_lock(${lockId}) as "lockAcquired"`);
    if (!lockResult[0].lockAcquired) {
      throw new Error('Failed to acquire advisory lock. Another rotation process might be running.');
    }

    this.isRotationInProgress = true;
    const startTime = Date.now();
    this.logger.log(`{ event: "ROTATION_STARTED", dryRun: ${dryRun}, batchSize: ${batchSize} }`);

    const summary: RotationSummary[] = [];
    const globalErrors: string[] = [];

    try {
      for (const [tableName, columns] of this.getTableGroups().entries()) {
        const tableSummary: RotationSummary = { table: tableName, wouldRotate: 0, wouldSkip: 0, wouldFail: 0 };
        const idColumn = columns[0].idColumn;

        // Resume point after a crash / restart in the middle of a table.
        const cursorKey = `key_rotation_cursor_${tableName}`;
        if (clearCursors || dryRun) await this.cacheManager.del(cursorKey);
        let lastProcessedId: any = (await this.cacheManager.get<any>(cursorKey)) ?? null;
        let batchIndex = 0;

        // Read the raw stored text (bypass the transformer); json columns hold a JSON string
        const selectFields = [
          `"${idColumn}" AS "__id"`,
          ...columns.map((c) => `${EncryptionUsageService.valueExpr(c)} AS "${c.column}"`),
        ].join(', ');

        for (;;) {
          batchIndex++;
          const batchStartTime = Date.now();
          const records = await this.dataSource.query(
            lastProcessedId === null
              ? `SELECT ${selectFields} FROM "${tableName}" ORDER BY "${idColumn}" ASC LIMIT $1`
              : `SELECT ${selectFields} FROM "${tableName}" WHERE "${idColumn}" > $2 ORDER BY "${idColumn}" ASC LIMIT $1`,
            lastProcessedId === null ? [batchSize] : [batchSize, lastProcessedId],
          );
          if (records.length === 0) break;

          let batchRotated = 0;
          let batchSkipped = 0;

          for (const record of records) {
            const recordId = record.__id;
            lastProcessedId = recordId;

            const queryRunner = this.dataSource.createQueryRunner();
            await queryRunner.connect();
            await queryRunner.startTransaction();
            try {
              const updates: Array<{ col: EncryptedColumnRef; value: string }> = [];
              for (const col of columns) {
                const value = this.storedText(record[col.column]);
                if (value && this.isEncryptedFormat(value) && this.encryptionService.needsReEncryption(value)) {
                  updates.push({ col, value: this.encryptionService.reEncrypt(value) });
                }
              }

              if (updates.length) {
                if (!dryRun) {
                  const setClauses = updates
                    .map((u, idx) => `"${u.col.column}" = ${u.col.json ? `${u.col.jsonType === 'json' ? 'to_json' : 'to_jsonb'}($${idx + 1}::text)` : `$${idx + 1}`}`)
                    .join(', ');
                  const values: any[] = updates.map((u) => u.value);
                  values.push(recordId);
                  await queryRunner.query(
                    `UPDATE "${tableName}" SET ${setClauses} WHERE "${idColumn}" = $${values.length}`,
                    values,
                  );
                }
                tableSummary.wouldRotate++;
                batchRotated++;
              } else {
                tableSummary.wouldSkip++;
                batchSkipped++;
              }

              if (dryRun) await queryRunner.rollbackTransaction();
              else await queryRunner.commitTransaction();
            } catch (error) {
              await queryRunner.rollbackTransaction();
              tableSummary.wouldFail++;
              const errorMsg = error instanceof Error ? error.message : String(error);
              this.logger.error(`{ event: "RECORD_FAILED", tableId: "${tableName}", recordId: "${recordId}", error: "${errorMsg}" }`);
              globalErrors.push(`${tableName} (ID: ${recordId}): ${errorMsg}`);
            } finally {
              await queryRunner.release();
            }
          }

          if (!dryRun) await this.cacheManager.set(cursorKey, lastProcessedId, 0);

          this.logger.log(
            `{ event: "BATCH_COMPLETED", tableId: "${tableName}", batchIndex: ${batchIndex}, durationMs: ${Date.now() - batchStartTime}, rotated: ${batchRotated}, skipped: ${batchSkipped} }`,
          );
          if (batchRotated > 0 && batchDelayMs > 0) await this.sleep(batchDelayMs);
        }

        // Table done: forget the resume point, so the NEXT rotation starts from
        // the beginning instead of silently skipping every row.
        await this.cacheManager.del(cursorKey);
        summary.push(tableSummary);
      }

      // Wrapped data keys of encrypted chat files (stored inside jsonb metadata)
      summary.push(await this.rotateChatFileKeys(dryRun, globalErrors));

      this.logger.log(`{ event: "ROTATION_FINISHED", durationMs: ${Date.now() - startTime}, summary: ${JSON.stringify(summary)} }`);
      // refresh the usage report so the admin sees the new state
      this.usage.scan().catch(() => undefined);
      return { success: globalErrors.length === 0, summary, errors: globalErrors };
    } catch (error) {
      const errorMsg = error instanceof Error ? error.message : String(error);
      this.logger.error(`Key rotation failed completely: ${errorMsg}`, error);
      return { success: false, summary, errors: [...globalErrors, errorMsg] };
    } finally {
      this.isRotationInProgress = false;
      await this.dataSource.query(`SELECT pg_advisory_unlock(${lockId})`);
    }
  }

  /** "vX:iv:tag:data" or legacy "iv:tag:data" — anything else is plain text left as-is. */
  private isEncryptedFormat(v: string): boolean {
    return /^[vV]\d+:/.test(v) || /^[A-Za-z0-9+/]+={0,2}:[A-Za-z0-9+/]+={0,2}:/.test(v);
  }

  private async rotateChatFileKeys(dryRun: boolean, errors: string[]): Promise<RotationSummary> {
    const m = this.dataSource.getMetadata(FileAttachmentEntity);
    const col = m.findColumnWithPropertyName('encryptionMetadata')!.databaseName;
    const s: RotationSummary = { table: `${m.tableName}.${col}.wrappedKey`, wouldRotate: 0, wouldSkip: 0, wouldFail: 0 };
    const rows = await this.dataSource.query(
      `SELECT id, "${col}"->>'wrappedKey' AS wk FROM "${m.tableName}" WHERE "${col}"->>'wrappedKey' IS NOT NULL`,
    );
    for (const r of rows) {
      if (!this.encryptionService.needsReEncryption(r.wk)) {
        s.wouldSkip++;
        continue;
      }
      try {
        const next = this.encryptionService.reEncrypt(r.wk);
        if (!dryRun) {
          await this.dataSource.query(
            `UPDATE "${m.tableName}" SET "${col}" = jsonb_set("${col}", '{wrappedKey}', to_jsonb($1::text))
              WHERE id = $2 AND "${col}"->>'wrappedKey' = $3`,
            [next, r.id, r.wk],
          );
        }
        s.wouldRotate++;
      } catch (e: any) {
        s.wouldFail++;
        errors.push(`${m.tableName} (ID: ${r.id}) wrappedKey: ${e.message}`);
      }
    }
    return s;
  }

  /**
   * Which key versions encrypted data needs right now (columns + files).
   * Kept compatible with the old controller shape (totalColumns /
   * columnsNeedingRotation) and adds the full usage report.
   */
  async checkRotationStatus(): Promise<{
    totalColumns: number;
    columnsNeedingRotation: Array<{ table: string; column: string; recordsNeedingRotation: number }>;
    report: EncryptionUsageReport;
    rekey: FileRekeyService['state'];
  }> {
    const report = await this.usage.scan();
    const active = report.activeVersion;
    const columnsNeedingRotation = report.columns
      .map((c) => ({
        table: c.table,
        column: c.column,
        recordsNeedingRotation: Object.entries(c.versions)
          .filter(([v]) => v !== active && v !== 'plain')
          .reduce((a, [, n]) => a + n, 0),
      }))
      .filter((c) => c.recordsNeedingRotation > 0);
    return { totalColumns: report.columns.length, columnsNeedingRotation, report, rekey: this.rekey.state };
  }

  async onApplicationBootstrap() {
    await this.boss.createQueue('cron-key-rotation-check');
    await this.boss.createQueue('cron-key-rotation-check__state__failed');

    await this.boss.work('cron-key-rotation-check', async (jobs: any) => {
      const jobArray = Array.isArray(jobs) ? jobs : [jobs];
      for (const _job of jobArray) {
        try {
          await this.scheduledRotationCheck();
        } catch (error) {
          this.logger.error(`Key rotation check failed: ${error.message}`, error.stack);
          throw error;
        }
      }
    });

    await this.boss.work('cron-key-rotation-check__state__failed', async (jobs: any) => {
      const jobArray = Array.isArray(jobs) ? jobs : [jobs];
      for (const job of jobArray) {
        this.logger.error(
          `[CRON DEAD-LETTER] Key rotation check permanently failed: ${JSON.stringify(job.data?.error || 'Unknown error')}`,
          job,
        );
      }
    });
  }

  async scheduledRotationCheck() {
    this.logger.log('Running scheduled key rotation check...');
    const status = await this.checkRotationStatus();
    if (status.report.missingVersions.length) {
      this.logger.error(`CRITICAL: data needs missing key version(s) ${status.report.missingVersions.join(', ')}`);
    } else if (status.columnsNeedingRotation.length > 0 || status.report.filesNeedingRekey > 0) {
      this.logger.warn(
        `Found ${status.columnsNeedingRotation.length} column(s) and ${status.report.filesNeedingRekey} file(s) not on the active key`,
      );
    } else {
      this.logger.log('All encryption keys are up to date');
    }
  }

  /** Move stored files onto their own data keys (background job). */
  async rotateFileEncryption(): Promise<{ queued: boolean; jobId: string | null; pending: number }> {
    const files = await this.usage.fileUsage();
    const pending =
      Object.values(files.documentsOnMasterKey).reduce((a, b) => a + b, 0) +
      Object.values(files.chatFilesOnMasterKey).reduce((a, b) => a + b, 0) +
      files.legacyDocuments;
    const jobId = await this.rekey.enqueue();
    return { queued: true, jobId, pending };
  }
}
