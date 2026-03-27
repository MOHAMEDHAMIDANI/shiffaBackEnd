import { MigrationInterface, QueryRunner } from 'typeorm';

export class AddCustomRoleToClinicStaff1708482000000 implements MigrationInterface {
  name = 'AddCustomRoleToClinicStaff1708482000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      DO $$
      BEGIN
        IF NOT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_name='clinic_staff' AND column_name='custom_role_id') THEN
          ALTER TABLE "clinic_staff" ADD "custom_role_id" uuid;
          ALTER TABLE "clinic_staff"
          ADD CONSTRAINT "FK_clinic_staff_custom_role"
          FOREIGN KEY ("custom_role_id")
          REFERENCES "clinic_role"("id") ON DELETE SET NULL;
          CREATE INDEX "IDX_clinic_staff_custom_role_id" ON "clinic_staff" ("custom_role_id");
        END IF;
      END $$;
    `);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`DROP INDEX "IDX_clinic_staff_custom_role_id"`);
    await queryRunner.query(`ALTER TABLE "clinic_staff" DROP CONSTRAINT "FK_clinic_staff_custom_role"`);
    await queryRunner.query(`ALTER TABLE "clinic_staff" DROP COLUMN "custom_role_id"`);
  }
}
