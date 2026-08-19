import { MigrationInterface, QueryRunner } from 'typeorm';

export class AddVisitIdToMedicalRecord1785111281466
  implements MigrationInterface
{
  name = 'AddVisitIdToMedicalRecord1785111281466';

  public async up(queryRunner: QueryRunner): Promise<void> {
    const hasMedRecVisit = await queryRunner.hasColumn(
      'medical_record',
      'visit_id',
    );
    if (!hasMedRecVisit) {
      await queryRunner.query(
        `ALTER TABLE "medical_record" ADD "visit_id" uuid`,
      );
    }

    // Use IF NOT EXISTS for indexes
    await queryRunner.query(
      `CREATE INDEX IF NOT EXISTS "IDX_8b9e87453e6ed55808cdca9d85" ON "prescription" ("visit_id") `,
    );
    await queryRunner.query(
      `CREATE INDEX IF NOT EXISTS "IDX_4f13cfb4ae6b94d4d34e6ecc0b" ON "medical_document" ("visit_id") `,
    );
    await queryRunner.query(
      `CREATE INDEX IF NOT EXISTS "IDX_993057a7ba99f365c5bbae00dc" ON "note" ("visit_id") `,
    );
    await queryRunner.query(
      `CREATE INDEX IF NOT EXISTS "IDX_416b83f6edbb2b9a729f94b762" ON "medical_record" ("visit_id") `,
    );

    // Foreign keys
    const presTable = await queryRunner.getTable('prescription');
    if (
      presTable &&
      !presTable.foreignKeys.some((fk) => fk.columnNames.includes('visit_id'))
    ) {
      await queryRunner.query(
        `ALTER TABLE "prescription" ADD CONSTRAINT "FK_8b9e87453e6ed55808cdca9d85a" FOREIGN KEY ("visit_id") REFERENCES "visit"("id") ON DELETE SET NULL ON UPDATE NO ACTION`,
      );
    }

    const docTable = await queryRunner.getTable('medical_document');
    if (
      docTable &&
      !docTable.foreignKeys.some((fk) => fk.columnNames.includes('visit_id'))
    ) {
      await queryRunner.query(
        `ALTER TABLE "medical_document" ADD CONSTRAINT "FK_4f13cfb4ae6b94d4d34e6ecc0bc" FOREIGN KEY ("visit_id") REFERENCES "visit"("id") ON DELETE SET NULL ON UPDATE NO ACTION`,
      );
    }

    const noteTable = await queryRunner.getTable('note');
    if (
      noteTable &&
      !noteTable.foreignKeys.some((fk) => fk.columnNames.includes('visit_id'))
    ) {
      await queryRunner.query(
        `ALTER TABLE "note" ADD CONSTRAINT "FK_993057a7ba99f365c5bbae00dc7" FOREIGN KEY ("visit_id") REFERENCES "visit"("id") ON DELETE SET NULL ON UPDATE NO ACTION`,
      );
    }

    const recTable = await queryRunner.getTable('medical_record');
    if (
      recTable &&
      !recTable.foreignKeys.some((fk) => fk.columnNames.includes('visit_id'))
    ) {
      await queryRunner.query(
        `ALTER TABLE "medical_record" ADD CONSTRAINT "FK_416b83f6edbb2b9a729f94b7626" FOREIGN KEY ("visit_id") REFERENCES "visit"("id") ON DELETE SET NULL ON UPDATE NO ACTION`,
      );
    }
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `ALTER TABLE "medical_record" DROP CONSTRAINT IF EXISTS "FK_416b83f6edbb2b9a729f94b7626"`,
    );
    await queryRunner.query(
      `ALTER TABLE "note" DROP CONSTRAINT IF EXISTS "FK_993057a7ba99f365c5bbae00dc7"`,
    );
    await queryRunner.query(
      `ALTER TABLE "medical_document" DROP CONSTRAINT IF EXISTS "FK_4f13cfb4ae6b94d4d34e6ecc0bc"`,
    );
    await queryRunner.query(
      `ALTER TABLE "prescription" DROP CONSTRAINT IF EXISTS "FK_8b9e87453e6ed55808cdca9d85a"`,
    );
    await queryRunner.query(
      `DROP INDEX IF EXISTS "public"."IDX_416b83f6edbb2b9a729f94b762"`,
    );
    await queryRunner.query(
      `DROP INDEX IF EXISTS "public"."IDX_993057a7ba99f365c5bbae00dc"`,
    );
    await queryRunner.query(
      `DROP INDEX IF EXISTS "public"."IDX_4f13cfb4ae6b94d4d34e6ecc0b"`,
    );
    await queryRunner.query(
      `DROP INDEX IF EXISTS "public"."IDX_8b9e87453e6ed55808cdca9d85"`,
    );
    await queryRunner.query(
      `ALTER TABLE "medical_record" DROP COLUMN IF EXISTS "visit_id"`,
    );
  }
}
