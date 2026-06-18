import { Injectable, Logger, OnApplicationBootstrap, Inject } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import { DataSource } from 'typeorm';
import { EncryptionService } from './encryption.service';
import { FileEncryptionService } from './file-encryption.service';
import { InjectPgBoss } from 'src/common/pg-boss/pg-boss.module';
import { PgBoss } from 'pg-boss';
import { CACHE_MANAGER } from '@nestjs/cache-manager';
import { Cache } from 'cache-manager';

interface ColumnToRotate {
    table: string;
    column: string;
    idColumn: string;
}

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

@Injectable()
export class KeyRotationService implements OnApplicationBootstrap {
    private readonly logger = new Logger(KeyRotationService.name);
    private isRotationInProgress = false;
    
    // Define which columns need encryption in your database
    private readonly encryptedColumns: ColumnToRotate[] = [
        { table: 'appointment', column: 'guestName', idColumn: 'id' },
        { table: 'appointment', column: 'guestPhone', idColumn: 'id' },
        { table: 'appointment', column: 'notes', idColumn: 'id' },
        { table: 'appointment', column: 'symptoms', idColumn: 'id' },
        { table: 'appointment', column: 'insuranceDetails', idColumn: 'id' },

        { table: 'recurring_appointment', column: 'notes', idColumn: 'id' },

        { table: 'message', column: 'content', idColumn: 'id' },
        { table: 'message', column: 'attachments', idColumn: 'id' },
        { table: 'message', column: 'voiceData', idColumn: 'id' },

        { table: 'file_attachment', column: 'fileUrl', idColumn: 'id' },
        { table: 'file_attachment', column: 'fileName', idColumn: 'id' },

        { table: 'clinic_join_request', column: 'message', idColumn: 'id' },
        { table: 'clinic_join_request', column: 'rejectionReason', idColumn: 'id' },

        { table: 'queue_ticket', column: 'patientName', idColumn: 'id' },
        { table: 'queue_ticket', column: 'patientPhone', idColumn: 'id' },
        { table: 'queue_ticket', column: 'holdReason', idColumn: 'id' },
        { table: 'queue_ticket', column: 'notes', idColumn: 'id' },

        { table: 'doctor_leave_request', column: 'reason', idColumn: 'id' },
        { table: 'doctor_leave_request', column: 'rejectionReason', idColumn: 'id' },

        { table: 'medical_document', column: 'title', idColumn: 'id' },
        { table: 'medical_document', column: 'fileUrl', idColumn: 'id' },
        { table: 'medical_document', column: 'fileHash', idColumn: 'id' },
        { table: 'medical_document', column: 'thumbnailUrl', idColumn: 'id' },
        { table: 'medical_document', column: 'description', idColumn: 'id' },
        { table: 'medical_document', column: 'tags', idColumn: 'id' },
        { table: 'medical_document', column: 'encryptionMetadata', idColumn: 'id' },

        { table: 'medical_record', column: 'data', idColumn: 'id' },

        { table: 'note', column: 'title', idColumn: 'id' },
        { table: 'note', column: 'content', idColumn: 'id' },
        { table: 'note', column: 'summary', idColumn: 'id' },
        { table: 'note', column: 'followUpInstructions', idColumn: 'id' },
        { table: 'note', column: 'prescriptionDetails', idColumn: 'id' },
        { table: 'note', column: 'diagnosisCodes', idColumn: 'id' },
        { table: 'note', column: 'signatureUrl', idColumn: 'id' },

        { table: 'notification', column: 'title', idColumn: 'id' },
        { table: 'notification', column: 'message', idColumn: 'id' },

        { table: 'patient', column: 'firstName', idColumn: 'id' },
        { table: 'patient', column: 'lastName', idColumn: 'id' },
        { table: 'patient', column: 'phoneNumber', idColumn: 'id' },
        { table: 'patient', column: 'allergies', idColumn: 'id' },
        { table: 'patient', column: 'chronicConditions', idColumn: 'id' },
        { table: 'patient', column: 'address', idColumn: 'id' },
        { table: 'patient', column: 'emergencyContactName', idColumn: 'id' },
        { table: 'patient', column: 'emergencyContactPhone', idColumn: 'id' },
        { table: 'patient', column: 'emergencyContactRelation', idColumn: 'id' },

        { table: 'prescription', column: 'diagnosis', idColumn: 'id' },
        { table: 'prescription', column: 'notes', idColumn: 'id' },
        { table: 'prescription', column: 'allergies', idColumn: 'id' },
        { table: 'prescription', column: 'digitalSignature', idColumn: 'id' },

        { table: 'prescription_history', column: 'notes', idColumn: 'id' },
        { table: 'prescription_history', column: 'ipAddress', idColumn: 'id' },
        { table: 'prescription_history', column: 'userAgent', idColumn: 'id' },

        { table: 'prescription_item', column: 'medicationName', idColumn: 'id' },
        { table: 'prescription_item', column: 'medicationNameAr', idColumn: 'id' },
        { table: 'prescription_item', column: 'medicationForm', idColumn: 'id' },
        { table: 'prescription_item', column: 'dci', idColumn: 'id' },
        { table: 'prescription_item', column: 'dosage', idColumn: 'id' },
        { table: 'prescription_item', column: 'frequency', idColumn: 'id' },
        { table: 'prescription_item', column: 'route', idColumn: 'id' },
        { table: 'prescription_item', column: 'instructions', idColumn: 'id' },
        { table: 'prescription_item', column: 'instructionsAr', idColumn: 'id' },
        { table: 'prescription_item', column: 'warnings', idColumn: 'id' },

        { table: 'prescription_template', column: 'description', idColumn: 'id' },
        { table: 'prescription_template', column: 'diagnosis', idColumn: 'id' },
        { table: 'prescription_template', column: 'diagnosisAr', idColumn: 'id' },
        { table: 'prescription_template', column: 'notes', idColumn: 'id' },

        { table: 'prescription_template_item', column: 'medicationName', idColumn: 'id' },
        { table: 'prescription_template_item', column: 'medicationNameAr', idColumn: 'id' },
        { table: 'prescription_template_item', column: 'dosage', idColumn: 'id' },
        { table: 'prescription_template_item', column: 'strength', idColumn: 'id' },
        { table: 'prescription_template_item', column: 'posology', idColumn: 'id' },
        { table: 'prescription_template_item', column: 'posologyAr', idColumn: 'id' },
        { table: 'prescription_template_item', column: 'route', idColumn: 'id' },
        { table: 'prescription_template_item', column: 'instructions', idColumn: 'id' },
        { table: 'prescription_template_item', column: 'instructionsAr', idColumn: 'id' },
    ];

    constructor(
        @InjectDataSource()
        private dataSource: DataSource,
        private encryptionService: EncryptionService,
        private fileEncryptionService: FileEncryptionService,
        @InjectPgBoss() private readonly boss: PgBoss,
        @Inject(CACHE_MANAGER) private cacheManager: Cache,
    ) {}

    /**
     * Group columns by table for per-record isolation
     */
    private getTableGroups(): Map<string, ColumnToRotate[]> {
        const groups = new Map<string, ColumnToRotate[]>();
        for (const col of this.encryptedColumns) {
            if (!groups.has(col.table)) {
                groups.set(col.table, []);
            }
            groups.get(col.table)!.push(col);
        }
        return groups;
    }

    private sleep(ms: number): Promise<void> {
        return new Promise(resolve => setTimeout(resolve, ms));
    }

    /**
     * PRODUCTION KEY ROTATION PROCESS
     * Supports per-record transactions and dry runs
     */
    async rotateEncryptionKeys(options: RotationOptions = {}): Promise<{
        success: boolean;
        summary: RotationSummary[];
        errors: string[];
    }> {
        const { dryRun = false, batchSize = 100, batchDelayMs = 50, clearCursors = false } = options;

        if (this.isRotationInProgress) {
            throw new Error('A key rotation job is already in progress.');
        }

        // Distributed DB Lock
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
            const tableGroups = this.getTableGroups();

            // Detect JSON/JSONB columns so we can correctly serialize raw strings for raw SQL queries
            const isJsonColumnMap = new Map<string, boolean>();
            for (const [tableName, columns] of tableGroups.entries()) {
                const schemaResult = await this.dataSource.query(`
                    SELECT column_name, data_type 
                    FROM information_schema.columns 
                    WHERE table_name = $1 AND column_name = ANY($2)
                `, [tableName, columns.map(c => c.column)]);
                
                for (const row of schemaResult) {
                    if (row.data_type === 'json' || row.data_type === 'jsonb') {
                        isJsonColumnMap.set(`${tableName}.${row.column_name}`, true);
                    }
                }
            }

            for (const [tableName, columns] of tableGroups.entries()) {
                const tableSummary: RotationSummary = {
                    table: tableName,
                    wouldRotate: 0,
                    wouldSkip: 0,
                    wouldFail: 0,
                };

                const cursorKey = `key_rotation_cursor_${tableName}`;
                if (clearCursors) {
                    await this.cacheManager.del(cursorKey);
                }
                
                let lastProcessedId = await this.cacheManager.get<string>(cursorKey) || '00000000-0000-0000-0000-000000000000'; // Assuming UUIDs
                let hasMoreRecords = true;
                let batchIndex = 0;

                while (hasMoreRecords) {
                    batchIndex++;
                    const batchStartTime = Date.now();
                    
                    // Build query to select id and all encrypted columns
                    const selectFields = [`"${columns[0].idColumn}"`, ...columns.map(c => `"${c.column}"`)].join(', ');
                    const idColumn = columns[0].idColumn;
                    
                    const records = await this.dataSource.query(
                        `SELECT ${selectFields} 
                         FROM "${tableName}" 
                         WHERE "${idColumn}" > $1 
                         ORDER BY "${idColumn}" ASC 
                         LIMIT $2`,
                        [lastProcessedId, batchSize]
                    );

                    if (records.length === 0) {
                        hasMoreRecords = false;
                        break;
                    }

                    let batchRotated = 0;
                    let batchSkipped = 0;

                    for (const record of records) {
                        const recordId = record[idColumn];
                        lastProcessedId = recordId;

                        const queryRunner = this.dataSource.createQueryRunner();
                        await queryRunner.connect();
                        await queryRunner.startTransaction();

                        try {
                            const updateData: Record<string, any> = {};
                            let needsUpdate = false;

                            for (const col of columns) {
                                const encryptedValue = record[col.column];
                                if (encryptedValue && this.encryptionService.needsReEncryption(encryptedValue)) {
                                    updateData[col.column] = this.encryptionService.reEncrypt(encryptedValue);
                                    needsUpdate = true;
                                }
                            }

                            if (needsUpdate) {
                                if (!dryRun) {
                                    const setClauses = Object.keys(updateData)
                                        .map((colName, idx) => `"${colName}" = $${idx + 1}`)
                                        .join(', ');
                                    const values = Object.keys(updateData).map(colName => {
                                        const val = updateData[colName];
                                        return isJsonColumnMap.get(`${tableName}.${colName}`) ? JSON.stringify(val) : val;
                                    });
                                    values.push(recordId); // the ID is the last parameter

                                    await queryRunner.query(
                                        `UPDATE "${tableName}" SET ${setClauses} WHERE "${idColumn}" = $${values.length}`,
                                        values
                                    );
                                }
                                tableSummary.wouldRotate++;
                                batchRotated++;
                            } else {
                                tableSummary.wouldSkip++;
                                batchSkipped++;
                            }

                            // Commit unless it's a dry run and we needed an update
                            if (dryRun) {
                                await queryRunner.rollbackTransaction();
                            } else {
                                await queryRunner.commitTransaction();
                            }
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

                    // Save cursor if not a dry run
                    if (!dryRun) {
                        await this.cacheManager.set(cursorKey, lastProcessedId, 0); // 0 means no TTL
                    }

                    const batchDuration = Date.now() - batchStartTime;
                    this.logger.log(`{ event: "BATCH_COMPLETED", tableId: "${tableName}", batchIndex: ${batchIndex}, durationMs: ${batchDuration}, rotated: ${batchRotated}, skipped: ${batchSkipped} }`);

                    // Adaptive delay: Only sleep if we actually performed database writes (wouldRotate > 0)
                    if (batchRotated > 0 && batchDelayMs > 0) {
                        await this.sleep(batchDelayMs);
                    }
                }

                summary.push(tableSummary);
            }

            const totalDuration = Date.now() - startTime;
            this.logger.log(`{ event: "ROTATION_FINISHED", durationMs: ${totalDuration}, summary: ${JSON.stringify(summary)} }`);

            return {
                success: true,
                summary,
                errors: globalErrors,
            };

        } catch (error) {
            const errorMsg = error instanceof Error ? error.message : String(error);
            this.logger.error(`Key rotation failed completely: ${errorMsg}`, error);
            return {
                success: false,
                summary,
                errors: [...globalErrors, errorMsg],
            };
        } finally {
            this.isRotationInProgress = false;
            await this.dataSource.query(`SELECT pg_advisory_unlock(${lockId})`);
        }
    }

    /**
     * Check how many records need re-encryption
     */
    async checkRotationStatus(): Promise<{
        totalColumns: number;
        columnsNeedingRotation: Array<{
            table: string;
            column: string;
            recordsNeedingRotation: number;
        }>;
    }> {
        const result = {
            totalColumns: this.encryptedColumns.length,
            columnsNeedingRotation: [],
        };

        for (const column of this.encryptedColumns) {
            const records = await this.dataSource.query(
                `SELECT "${column.column}" 
                 FROM "${column.table}" 
                 WHERE "${column.column}" IS NOT NULL`,
            );

            const needsRotation = records.filter((r) =>
                this.encryptionService.needsReEncryption(r[column.column]),
            ).length;

            if (needsRotation > 0) {
                result.columnsNeedingRotation.push({
                    table: column.table,
                    column: column.column,
                    recordsNeedingRotation: needsRotation,
                });
            }
        }

        return result;
    }

    async onApplicationBootstrap() {
        await this.boss.createQueue('cron-key-rotation-check');
        await this.boss.createQueue('cron-key-rotation-check__state__failed');

        await this.boss.work(
            'cron-key-rotation-check',
            async (jobs: any) => {
                const jobArray = Array.isArray(jobs) ? jobs : [jobs];
                for (const job of jobArray) {
                    try {
                        await this.scheduledRotationCheck();
                    } catch (error) {
                        this.logger.error(`Key rotation check failed: ${error.message}`, error.stack);
                        throw error;
                    }
                }
            }
        );

        // Observability for dead-letter/failed jobs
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

    /**
     * Optional: Schedule automatic rotation check (run monthly)
     * Now triggered by pg-boss direct worker
     */
    async scheduledRotationCheck() {
        this.logger.log('Running scheduled key rotation check...');
        const status = await this.checkRotationStatus();
        
        if (status.columnsNeedingRotation.length > 0) {
            this.logger.warn(
                `Found ${status.columnsNeedingRotation.length} columns needing key rotation`,
            );
            // Optionally send alert/notification to admin
        } else {
            this.logger.log('All encryption keys are up to date');
        }
    }

    /**
     * Rotate file encryption (for files stored on disk)
     * Currently unsupported for Supabase storage
     */
    async rotateFileEncryption(
        filePaths: string[],
    ): Promise<{
        success: boolean;
        rotated: number;
        failed: number;
    }> {
        throw new Error('Not Implemented: File rotation for Supabase storage is not yet supported in this phase.');
    }
}
