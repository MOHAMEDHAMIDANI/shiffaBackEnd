import { Injectable, Logger, OnApplicationBootstrap } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import { DataSource } from 'typeorm';
import { EncryptionService } from './encryption.service';
import { FileEncryptionService } from './file-encryption.service';
import { InjectPgBoss } from 'src/common/pg-boss/pg-boss.module';
import { PgBoss } from 'pg-boss';

interface ColumnToRotate {
    table: string;
    column: string;
    idColumn: string;
}

@Injectable()
export class KeyRotationService implements OnApplicationBootstrap {
    private readonly logger = new Logger(KeyRotationService.name);
    
    // Define which columns need encryption in your database
    private readonly encryptedColumns: ColumnToRotate[] = [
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
    ) {}

    /**
     * PRODUCTION KEY ROTATION PROCESS
     * Run this command manually or schedule it
     */
    async rotateEncryptionKeys(): Promise<{
        success: boolean;
        rotated: number;
        failed: number;
        errors: string[];
    }> {
        this.logger.log('Starting key rotation process...');
        
        const result = {
            success: true,
            rotated: 0,
            failed: 0,
            errors: [] as string[],
        };

        // Use transaction to ensure data consistency
        const queryRunner = this.dataSource.createQueryRunner();
        await queryRunner.connect();

        try {
            await queryRunner.startTransaction();

            // Rotate each encrypted column
            for (const column of this.encryptedColumns) {
                try {
                    const rotatedCount = await this.rotateTableColumn(
                        queryRunner,
                        column,
                    );
                    result.rotated += rotatedCount;
                    this.logger.log(
                        `Rotated ${rotatedCount} records in ${column.table}.${column.column}`,
                    );
                } catch (error) {
                    result.failed++;
                    result.errors.push(
                        `${column.table}.${column.column}: ${error instanceof Error ? error.message : String(error)}`,
                    );
                    this.logger.error(
                        `Failed to rotate ${column.table}.${column.column}`,
                        error,
                    );
                }
            }

            await queryRunner.commitTransaction();
            
            this.logger.log(
                `Key rotation completed: ${result.rotated} rotated, ${result.failed} failed`,
            );
            
        } catch (error) {
            await queryRunner.rollbackTransaction();
            result.success = false;
            result.errors.push(
                `Transaction failed: ${error instanceof Error ? error.message : String(error)}`,
            );
            this.logger.error('Key rotation transaction failed', error);
        } finally {
            await queryRunner.release();
        }

        return result;
    }

    /**
     * Rotate keys for a specific table column
     */
    private async rotateTableColumn(
        queryRunner: any,
        column: ColumnToRotate,
    ): Promise<number> {
        const batchSize = 100; // Process in batches to avoid memory issues
        let offset = 0;
        let rotatedCount = 0;

        while (true) {
            // Fetch batch of records
            const records = await queryRunner.query(
                `SELECT ${column.idColumn}, ${column.column} 
                 FROM ${column.table} 
                 WHERE ${column.column} IS NOT NULL 
                 ORDER BY ${column.idColumn} 
                 LIMIT ${batchSize} OFFSET ${offset}`,
            );

            if (records.length === 0) break;

            // Re-encrypt each record
            for (const record of records) {
                const encryptedValue = record[column.column];
                
                // Check if needs re-encryption
                if (this.encryptionService.needsReEncryption(encryptedValue)) {
                    const reEncryptedValue = this.encryptionService.reEncrypt(encryptedValue);
                    
                    await queryRunner.query(
                        `UPDATE ${column.table} 
                         SET ${column.column} = $1 
                         WHERE ${column.idColumn} = $2`,
                        [reEncryptedValue, record[column.idColumn]],
                    );
                    
                    rotatedCount++;
                }
            }

            offset += batchSize;
        }

        return rotatedCount;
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
                `SELECT ${column.column} 
                 FROM ${column.table} 
                 WHERE ${column.column} IS NOT NULL`,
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
     */
    async rotateFileEncryption(
        filePaths: string[],
    ): Promise<{
        success: boolean;
        rotated: number;
        failed: number;
    }> {
        const result = { success: true, rotated: 0, failed: 0 };

        for (const filePath of filePaths) {
            try {
                const tempPath = `${filePath}.tmp`;
                await this.fileEncryptionService.reEncryptFile(filePath, tempPath);
                result.rotated++;
            } catch (error) {
                result.failed++;
                this.logger.error(`Failed to rotate file: ${filePath}`, error);
            }
        }

        return result;
    }
}
