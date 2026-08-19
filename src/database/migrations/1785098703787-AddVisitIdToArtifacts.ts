import { MigrationInterface, QueryRunner } from 'typeorm';

export class AddVisitIdToArtifacts1785098703787 implements MigrationInterface {
  name = 'AddVisitIdToArtifacts1785098703787';

  public async up(queryRunner: QueryRunner): Promise<void> {
    // Add columns if they don't exist
    const hasPrescriptionVisit = await queryRunner.hasColumn(
      'prescription',
      'visit_id',
    );
    if (!hasPrescriptionVisit) {
      await queryRunner.query(`ALTER TABLE "prescription" ADD "visit_id" uuid`);
      await queryRunner.query(
        `ALTER TABLE "prescription" ADD CONSTRAINT "FK_prescription_visit_id" FOREIGN KEY ("visit_id") REFERENCES "visit"("id") ON DELETE SET NULL ON UPDATE NO ACTION`,
      );
      await queryRunner.query(
        `CREATE INDEX "IDX_prescription_visit_id" ON "prescription" ("visit_id")`,
      );
    }

    const hasDocVisit = await queryRunner.hasColumn(
      'medical_document',
      'visit_id',
    );
    if (!hasDocVisit) {
      await queryRunner.query(
        `ALTER TABLE "medical_document" ADD "visit_id" uuid`,
      );
      await queryRunner.query(
        `ALTER TABLE "medical_document" ADD CONSTRAINT "FK_medical_document_visit_id" FOREIGN KEY ("visit_id") REFERENCES "visit"("id") ON DELETE SET NULL ON UPDATE NO ACTION`,
      );
      await queryRunner.query(
        `CREATE INDEX "IDX_medical_document_visit_id" ON "medical_document" ("visit_id")`,
      );
    }

    const hasNoteVisit = await queryRunner.hasColumn('note', 'visit_id');
    if (!hasNoteVisit) {
      await queryRunner.query(`ALTER TABLE "note" ADD "visit_id" uuid`);
      await queryRunner.query(
        `ALTER TABLE "note" ADD CONSTRAINT "FK_note_visit_id" FOREIGN KEY ("visit_id") REFERENCES "visit"("id") ON DELETE SET NULL ON UPDATE NO ACTION`,
      );
      await queryRunner.query(
        `CREATE INDEX "IDX_note_visit_id" ON "note" ("visit_id")`,
      );
    }
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    // Drop foreign keys
    await queryRunner.query(
      `ALTER TABLE "note" DROP CONSTRAINT IF EXISTS "FK_note_visit_id"`,
    );
    await queryRunner.query(
      `ALTER TABLE "medical_document" DROP CONSTRAINT IF EXISTS "FK_medical_document_visit_id"`,
    );
    await queryRunner.query(
      `ALTER TABLE "prescription" DROP CONSTRAINT IF EXISTS "FK_prescription_visit_id"`,
    );

    // Drop indexes
    await queryRunner.query(`DROP INDEX IF EXISTS "IDX_note_visit_id"`);
    await queryRunner.query(
      `DROP INDEX IF EXISTS "IDX_medical_document_visit_id"`,
    );
    await queryRunner.query(`DROP INDEX IF EXISTS "IDX_prescription_visit_id"`);

    // Drop columns
    await queryRunner.query(
      `ALTER TABLE "note" DROP COLUMN IF EXISTS "visit_id"`,
    );
    await queryRunner.query(
      `ALTER TABLE "medical_document" DROP COLUMN IF EXISTS "visit_id"`,
    );
    await queryRunner.query(
      `ALTER TABLE "prescription" DROP COLUMN IF EXISTS "visit_id"`,
    );
  }
}
