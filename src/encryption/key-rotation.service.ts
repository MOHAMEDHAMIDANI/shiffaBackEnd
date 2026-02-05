// src/encryption/key-rotation.service.ts
import { Injectable, Logger } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import { DataSource } from 'typeorm';
import { EncryptionService } from './encryption.service';
import { FileEncryptionService } from './file-encryption.service';
import { Cron, CronExpression } from '@nestjs/schedule';

interface ColumnToRotate {
    table: string;
    column: string;
    idColumn: string;
}

@Injectable()
export class KeyRotationService {
    private readonly logger = new Logger(KeyRotationService.name);
    
    // Define which columns need encryption in your database
    private readonly encryptedColumns: ColumnToRotate[] = [
        // Example: Add your encrypted columns here
        // { table: 'patient', column: 'ssn', idColumn: 'id' },
        // { table: 'patient', column: 'phone', idColumn: 'id' },
        // { table: 'medical_record', column: 'diagnosis', idColumn: 'id' },
        // { table: 'user', column: 'email', idColumn: 'id' },
    ];

    constructor(
        @InjectDataSource()
        private dataSource: DataSource,
        private encryptionService: EncryptionService,
        private fileEncryptionService: FileEncryptionService,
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
                        `${column.table}.${column.column}: ${error.message}`,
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
            result.errors.push(`Transaction failed: ${error.message}`);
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

    /**
     * Optional: Schedule automatic rotation check (run monthly)
     * Remove @Cron decorator if you prefer manual rotation
     */
    @Cron(CronExpression.EVERY_1ST_DAY_OF_MONTH_AT_MIDNIGHT)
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
