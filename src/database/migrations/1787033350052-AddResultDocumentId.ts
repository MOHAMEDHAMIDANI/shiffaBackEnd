import { MigrationInterface, QueryRunner } from "typeorm";

export class AddResultDocumentId1787033350052 implements MigrationInterface {
    name = 'AddResultDocumentId1787033350052'

    public async up(queryRunner: QueryRunner): Promise<void> {
        await queryRunner.query(`
            DO $$
            BEGIN
                IF NOT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_name='radiology_result' AND column_name='result_document_id') THEN
                    ALTER TABLE "radiology_result" ADD "result_document_id" uuid;
                END IF;
            END $$;
        `);
        
        await queryRunner.query(`
            DO $$
            BEGIN
                IF NOT EXISTS (
                    SELECT 1 FROM information_schema.table_constraints 
                    WHERE constraint_name='FK_5493b502bbe5835ee3e3a1c6846'
                ) THEN
                    ALTER TABLE "radiology_result" ADD CONSTRAINT "FK_5493b502bbe5835ee3e3a1c6846" FOREIGN KEY ("result_document_id") REFERENCES "medical_document"("id") ON DELETE SET NULL ON UPDATE NO ACTION;
                END IF;
            END $$;
        `);
    }

    public async down(queryRunner: QueryRunner): Promise<void> {
        await queryRunner.query(`ALTER TABLE "radiology_result" DROP CONSTRAINT "FK_5493b502bbe5835ee3e3a1c6846"`);
        await queryRunner.query(`ALTER TABLE "radiology_result" DROP COLUMN "result_document_id"`);
    }

}
