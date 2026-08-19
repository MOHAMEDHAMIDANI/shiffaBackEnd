import { MigrationInterface, QueryRunner } from "typeorm";

export class MakeUploaderIdNullable1787036474251 implements MigrationInterface {
    name = 'MakeUploaderIdNullable1787036474251'

    public async up(queryRunner: QueryRunner): Promise<void> {
        await queryRunner.query(`ALTER TABLE "medical_document" DROP CONSTRAINT "FK_fa67bcf90b2a83baaaa62bcaa18"`);
        await queryRunner.query(`ALTER TABLE "medical_document" ALTER COLUMN "uploader_id" DROP NOT NULL`);
        await queryRunner.query(`ALTER TABLE "medical_document" ADD CONSTRAINT "FK_fa67bcf90b2a83baaaa62bcaa18" FOREIGN KEY ("uploader_id") REFERENCES "user"("id") ON DELETE NO ACTION ON UPDATE NO ACTION`);
    }

    public async down(queryRunner: QueryRunner): Promise<void> {
        await queryRunner.query(`ALTER TABLE "medical_document" DROP CONSTRAINT "FK_fa67bcf90b2a83baaaa62bcaa18"`);
        await queryRunner.query(`ALTER TABLE "medical_document" ALTER COLUMN "uploader_id" SET NOT NULL`);
        await queryRunner.query(`ALTER TABLE "medical_document" ADD CONSTRAINT "FK_fa67bcf90b2a83baaaa62bcaa18" FOREIGN KEY ("uploader_id") REFERENCES "user"("id") ON DELETE NO ACTION ON UPDATE NO ACTION`);
    }

}
