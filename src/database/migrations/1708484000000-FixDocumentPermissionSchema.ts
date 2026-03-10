import { MigrationInterface, QueryRunner } from 'typeorm';

export class FixDocumentPermissionSchema1708484000000 implements MigrationInterface {
  name = 'FixDocumentPermissionSchema1708484000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    const table = await queryRunner.getTable('document_permission');

    // List of columns to add if they don't exist
    const columnsToAdd = [
      { name: 'patientId', type: 'uuid', isNullable: false }, // Entity has it as non-nullable
      { name: 'patientConsentObtained', type: 'boolean', default: 'false' },
      { name: 'patientConsentDate', type: 'timestamptz', isNullable: true },
      { name: 'consentDocumentId', type: 'text', isNullable: true },
      { name: 'purpose', type: 'text', isNullable: true },
      { name: 'canDelegate', type: 'boolean', default: 'false' },
      { name: 'delegatedFrom', type: 'uuid', isNullable: true },
      { name: 'delegationLevel', type: 'integer', default: '0' },
      { name: 'maxDelegationDepth', type: 'integer', isNullable: true },
      { name: 'allowedActions', type: 'text', isArray: true, isNullable: true },
      { name: 'watermarkToken', type: 'text', isNullable: true },
      { name: 'requiresEncryption', type: 'boolean', default: 'true' },
      { name: 'requireMfa', type: 'boolean', default: 'false' },
      { name: 'requireDeviceVerification', type: 'boolean', default: 'false' },
      { name: 'notifyOnAccess', type: 'boolean', default: 'true' },
      { name: 'notifyPatientOnGrant', type: 'boolean', default: 'true' },
      { name: 'legalBasis', type: 'text', isNullable: true },
      { name: 'metadata', type: 'json', isNullable: true },
    ];

    for (const col of columnsToAdd) {
      const hasColumn = table?.columns.find(c => c.name === col.name);
      if (!hasColumn) {
        let typeStr = col.type;
        if (col.isArray) typeStr += ' array';

        let query = `ALTER TABLE "document_permission" ADD "${col.name}" ${typeStr}`;
        if (col.default !== undefined) query += ` DEFAULT ${col.default}`;
        if (!col.isNullable && col.default === undefined) {
           // If we add a non-nullable column without default to an existing table,
           // we need a temporary default or it will fail if table has data.
           // Since we don't know the data, we'll make it nullable temporarily or use a dummy uuid.
           query = `ALTER TABLE "document_permission" ADD "${col.name}" ${typeStr} DEFAULT '00000000-0000-0000-0000-000000000000'`;
        } else if (!col.isNullable) {
           query += ` NOT NULL`;
        }

        await queryRunner.query(query);
      }
    }

    // Add indexes (IF NOT EXISTS is not standard SQL for CREATE INDEX in all PG versions, but we can check first)
    const indices = [
      { name: 'IDX_document_permission_patientId', columns: ['patientId'] },
      { name: 'IDX_document_permission_delegatedFrom', columns: ['delegatedFrom'] },
    ];

    for (const idx of indices) {
      const hasIndex = table?.indices.find(i => i.name === idx.name);
      if (!hasIndex) {
        await queryRunner.query(`CREATE INDEX "${idx.name}" ON "document_permission" ("${idx.columns.join('","')}")`);
      }
    }
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    const columnsToDrop = [
      'metadata', 'legalBasis', 'notifyPatientOnGrant', 'notifyOnAccess',
      'requireDeviceVerification', 'requireMfa', 'requiresEncryption',
      'watermarkToken', 'allowedActions', 'maxDelegationDepth',
      'delegationLevel', 'delegatedFrom', 'canDelegate', 'purpose',
      'consentDocumentId', 'patientConsentDate', 'patientConsentObtained', 'patientId'
    ];

    for (const col of columnsToDrop) {
      await queryRunner.query(`ALTER TABLE "document_permission" DROP COLUMN IF EXISTS "${col}"`);
    }
  }
}
