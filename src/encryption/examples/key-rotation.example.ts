// // Example: Key rotation in production

// import { Controller, Post, Get, Body } from '@nestjs/common';
// import { KeyRotationService } from '../key-rotation.service';

// // ============================================
// // Admin Controller for Key Rotation
// // ============================================

// @Controller('admin/key-rotation')
// export class KeyRotationAdminController {
//     constructor(private keyRotationService: KeyRotationService) {}

//     /**
//      * Check rotation status
//      * GET /admin/key-rotation/status
//      */
//     @Get('status')
//     async checkStatus() {
//         const status = await this.keyRotationService.checkRotationStatus();
        
//         return {
//             totalColumns: status.totalColumns,
//             columnsNeedingRotation: status.columnsNeedingRotation.length,
//             details: status.columnsNeedingRotation,
//             recommendation: status.columnsNeedingRotation.length > 0
//                 ? 'Key rotation recommended'
//                 : 'All keys are up to date',
//         };
//     }

//     /**
//      * Perform key rotation
//      * POST /admin/key-rotation/rotate
//      * 
//      * WARNING: This should be protected with authentication!
//      */
//     @Post('rotate')
//     async rotateKeys() {
//         const result = await this.keyRotationService.rotateEncryptionKeys();
        
//         return {
//             success: result.success,
//             summary: {
//                 recordsRotated: result.rotated,
//                 failures: result.failed,
//             },
//             errors: result.errors,
//             message: result.success
//                 ? `Successfully rotated ${result.rotated} records`
//                 : 'Key rotation completed with errors',
//         };
//     }

//     /**
//      * Rotate file encryption
//      * POST /admin/key-rotation/rotate-files
//      */
//     @Post('rotate-files')
//     async rotateFiles(@Body() body: { filePaths: string[] }) {
//         const result = await this.keyRotationService.rotateFileEncryption(
//             body.filePaths,
//         );
        
//         return {
//             success: result.success,
//             filesRotated: result.rotated,
//             failures: result.failed,
//         };
//     }
// }

// // ============================================
// // Production Key Rotation Workflow
// // ============================================

// /**
//  * STEP-BY-STEP PRODUCTION KEY ROTATION
//  * 
//  * 1. PREPARATION (Before rotation)
//  * ================================
//  */

// // Generate new key
// // Run: node -e "console.log(require('crypto').randomBytes(32).toString('base64'))"
// // Output: Abc123XYZ...new-key-base64

// // Backup current database (CRITICAL!)
// // Run: pg_dump -U user -d database > backup_before_rotation_$(date +%Y%m%d).sql

// /**
//  * 2. UPDATE ENVIRONMENT VARIABLES
//  * ================================
//  */

// // OLD Configuration (.env):
// // ENCRYPTION_KEY=old-key-base64
// // ENCRYPTION_KEY_VERSION=1

// // NEW Configuration (.env):
// // ENCRYPTION_KEY=new-key-base64          ← New key
// // ENCRYPTION_KEY_VERSION=2               ← Increment version
// // ENCRYPTION_KEY_V1=old-key-base64       ← Keep old key for backwards compatibility

// /**
//  * 3. DEPLOY NEW VERSION (Zero Downtime)
//  * ======================================
//  */

// // Deploy strategy:
// // - Blue-Green deployment
// // - Rolling updates
// // - Canary deployment

// // After deployment, the application will:
// // ✓ Encrypt NEW data with version 2 key
// // ✓ Decrypt OLD data with version 1 key
// // ✓ Decrypt NEW data with version 2 key

// /**
//  * 4. RE-ENCRYPT OLD DATA
//  * ======================
//  */

// // Check what needs rotation:
// // GET http://your-api.com/admin/key-rotation/status

// // Example response:
// // {
// //   "totalColumns": 5,
// //   "columnsNeedingRotation": 3,
// //   "details": [
// //     {
// //       "table": "patient",
// //       "column": "ssn",
// //       "recordsNeedingRotation": 15000
// //     },
// //     {
// //       "table": "medical_record",
// //       "column": "diagnosis",
// //       "recordsNeedingRotation": 50000
// //     }
// //   ]
// // }

// // Perform rotation (during low-traffic hours):
// // POST http://your-api.com/admin/key-rotation/rotate

// // Monitor progress in logs:
// // [KeyRotationService] Starting key rotation process...
// // [KeyRotationService] Rotated 15000 records in patient.ssn
// // [KeyRotationService] Rotated 50000 records in medical_record.diagnosis
// // [KeyRotationService] Key rotation completed: 65000 rotated, 0 failed

// /**
//  * 5. VERIFY ROTATION
//  * ==================
//  */

// // Check status again:
// // GET http://your-api.com/admin/key-rotation/status

// // Expected response:
// // {
// //   "totalColumns": 5,
// //   "columnsNeedingRotation": 0,
// //   "recommendation": "All keys are up to date"
// // }

// // Test data access:
// // - Read encrypted data (should work normally)
// // - Write new data (should use v2 key)
// // - Verify old data still decrypts correctly

// /**
//  * 6. CLEANUP (After 30+ days)
//  * ============================
//  */

// // Once all data is re-encrypted and verified:
// // Remove old key from environment variables:

// // Before cleanup (.env):
// // ENCRYPTION_KEY=new-key-base64
// // ENCRYPTION_KEY_VERSION=2
// // ENCRYPTION_KEY_V1=old-key-base64    ← Remove this line

// // After cleanup (.env):
// // ENCRYPTION_KEY=new-key-base64
// // ENCRYPTION_KEY_VERSION=2

// // Securely delete old key:
// // - Remove from secrets manager
// // - Remove from backup files (if applicable)
// // - Document in audit log

// /**
//  * ALTERNATIVE: CLI-based key rotation
//  */

// import { Command } from 'nestjs-command';
// import { Injectable } from '@nestjs/common';

// @Injectable()
// export class KeyRotationCommand {
//     constructor(private keyRotationService: KeyRotationService) {}

//     @Command({
//         command: 'encryption:rotate',
//         describe: 'Rotate encryption keys',
//     })
//     async rotate() {
//         console.log('Starting key rotation...');
        
//         const status = await this.keyRotationService.checkRotationStatus();
//         console.log(`Found ${status.columnsNeedingRotation.length} columns needing rotation`);
        
//         if (status.columnsNeedingRotation.length === 0) {
//             console.log('All keys are up to date!');
//             return;
//         }

//         const result = await this.keyRotationService.rotateEncryptionKeys();
        
//         console.log(`Rotation complete:`);
//         console.log(`  ✓ Rotated: ${result.rotated}`);
//         console.log(`  ✗ Failed: ${result.failed}`);
        
//         if (result.errors.length > 0) {
//             console.error('Errors:');
//             result.errors.forEach(err => console.error(`  - ${err}`));
//         }
//     }

//     @Command({
//         command: 'encryption:status',
//         describe: 'Check key rotation status',
//     })
//     async status() {
//         const status = await this.keyRotationService.checkRotationStatus();
        
//         console.log(`Total encrypted columns: ${status.totalColumns}`);
//         console.log(`Columns needing rotation: ${status.columnsNeedingRotation.length}`);
        
//         if (status.columnsNeedingRotation.length > 0) {
//             console.log('\nDetails:');
//             status.columnsNeedingRotation.forEach(col => {
//                 console.log(`  ${col.table}.${col.column}: ${col.recordsNeedingRotation} records`);
//             });
//         } else {
//             console.log('✓ All keys are up to date!');
//         }
//     }
// }

// // Usage:
// // npm run cli encryption:status
// // npm run cli encryption:rotate

// /**
//  * MONITORING AND ALERTS
//  */

// import { Injectable, Logger } from '@nestjs/common';
// import { Cron, CronExpression } from '@nestjs/schedule';

// @Injectable()
// export class KeyRotationMonitoring {
//     private readonly logger = new Logger(KeyRotationMonitoring.name);

//     constructor(private keyRotationService: KeyRotationService) {}

//     /**
//      * Check key rotation status daily
//      */
//     @Cron(CronExpression.EVERY_DAY_AT_2AM)
//     async dailyCheck() {
//         const status = await this.keyRotationService.checkRotationStatus();
        
//         if (status.columnsNeedingRotation.length > 0) {
//             const totalRecords = status.columnsNeedingRotation.reduce(
//                 (sum, col) => sum + col.recordsNeedingRotation,
//                 0,
//             );
            
//             this.logger.warn(
//                 `⚠️ Key rotation required: ${totalRecords} records across ${status.columnsNeedingRotation.length} columns`,
//             );
            
//             // Send alert to admin (email, Slack, etc.)
//             // await this.notificationService.sendAlert({
//             //     type: 'KEY_ROTATION_REQUIRED',
//             //     message: `${totalRecords} records need key rotation`,
//             //     details: status.columnsNeedingRotation,
//             // });
//         }
//     }

//     /**
//      * Check for key age (remind to rotate every 90 days)
//      */
//     @Cron(CronExpression.EVERY_1ST_DAY_OF_MONTH_AT_MIDNIGHT)
//     async monthlyKeyAgeCheck() {
//         // Get key creation date from config or database
//         const keyCreatedAt = new Date('2024-01-01'); // Example
//         const now = new Date();
//         const daysSinceCreation = Math.floor(
//             (now.getTime() - keyCreatedAt.getTime()) / (1000 * 60 * 60 * 24),
//         );

//         if (daysSinceCreation >= 90) {
//             this.logger.warn(
//                 `⚠️ Encryption key is ${daysSinceCreation} days old. Rotation recommended.`,
//             );
            
//             // Send alert
//             // await this.notificationService.sendAlert({
//             //     type: 'KEY_AGE_WARNING',
//             //     message: `Encryption key is ${daysSinceCreation} days old`,
//             // });
//         }
//     }
// }
