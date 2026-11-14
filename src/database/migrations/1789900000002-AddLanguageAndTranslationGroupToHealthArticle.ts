import { MigrationInterface, QueryRunner } from 'typeorm';

export class AddLanguageAndTranslationGroupToHealthArticle1789900000002
  implements MigrationInterface
{
  name = 'AddLanguageAndTranslationGroupToHealthArticle1789900000002';

  async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      ALTER TABLE "health_article"
        ADD COLUMN IF NOT EXISTS "language" varchar(10) NOT NULL DEFAULT 'fr',
        ADD COLUMN IF NOT EXISTS "translationGroupId" varchar(120) NULL;
    `);

    await queryRunner.query(`
      CREATE INDEX IF NOT EXISTS "IDX_health_article_language" ON "health_article" ("language");
    `);

    await queryRunner.query(`
      CREATE INDEX IF NOT EXISTS "IDX_health_article_translationGroupId" ON "health_article" ("translationGroupId");
    `);
  }

  async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      DROP INDEX IF EXISTS "IDX_health_article_translationGroupId";
      DROP INDEX IF EXISTS "IDX_health_article_language";
      ALTER TABLE "health_article"
        DROP COLUMN IF EXISTS "translationGroupId",
        DROP COLUMN IF EXISTS "language";
    `);
  }
}
