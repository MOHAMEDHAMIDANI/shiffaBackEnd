import { MigrationInterface, QueryRunner } from 'typeorm';

export class AddPasswordFieldsToUser1789800000000 implements MigrationInterface {
  name = 'AddPasswordFieldsToUser1789800000000';

  async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      ALTER TABLE "user"
        ADD COLUMN IF NOT EXISTS "password" varchar(255) NULL,
        ADD COLUMN IF NOT EXISTS "password_set_at" timestamptz NULL
    `);
  }

  async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      ALTER TABLE "user"
        DROP COLUMN IF EXISTS "password",
        DROP COLUMN IF EXISTS "password_set_at"
    `);
  }
}
