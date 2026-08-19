import { MigrationInterface, QueryRunner } from 'typeorm';

export class AddVisitDateAndRelations1783395952994
  implements MigrationInterface
{
  name = 'AddVisitDateAndRelations1783395952994';

  public async up(queryRunner: QueryRunner): Promise<void> {
    // Add visit_date column with default to now() for existing rows
    await queryRunner.query(
      `ALTER TABLE "visit" ADD "visit_date" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now()`,
    );

    // Add index on visit_date
    await queryRunner.query(
      `CREATE INDEX "IDX_d7bfa8170ae60a8c84eed3fe91" ON "visit" ("visit_date")`,
    );

    // Add index on status for clinic
    await queryRunner.query(
      `CREATE INDEX "IDX_2a0537de7b53e7f80783274b05" ON "visit" ("clinic_id", "status")`,
    );

    // Add foreign key for patient_id -> patient.id with RESTRICT
    await queryRunner.query(
      `ALTER TABLE "visit" ADD CONSTRAINT "FK_6a903535b65e0387fc5d796358" FOREIGN KEY ("patient_id") REFERENCES "patient"("id") ON DELETE RESTRICT ON UPDATE NO ACTION`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `ALTER TABLE "visit" DROP CONSTRAINT "FK_6a903535b65e0387fc5d796358"`,
    );
    await queryRunner.query(
      `DROP INDEX "public"."IDX_2a0537de7b53e7f80783274b05"`,
    );
    await queryRunner.query(
      `DROP INDEX "public"."IDX_d7bfa8170ae60a8c84eed3fe91"`,
    );
    await queryRunner.query(`ALTER TABLE "visit" DROP COLUMN "visit_date"`);
  }
}
