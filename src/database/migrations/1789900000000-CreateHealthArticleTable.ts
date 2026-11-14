import { MigrationInterface, QueryRunner } from 'typeorm';

export class CreateHealthArticleTable1789900000000 implements MigrationInterface {
  name = 'CreateHealthArticleTable1789900000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`CREATE EXTENSION IF NOT EXISTS "uuid-ossp";`);

    // 1. Create article_category_enum
    await queryRunner.query(`
      DO $$ BEGIN
        IF NOT EXISTS (SELECT 1 FROM pg_type WHERE typname = 'article_category_enum') THEN
          CREATE TYPE "public"."article_category_enum" AS ENUM(
            'GENERAL',
            'DIABETES',
            'HYPERTENSION',
            'HEART',
            'MENTAL_HEALTH',
            'NUTRITION',
            'MEDICATIONS',
            'WOMENS_HEALTH',
            'PEDIATRICS',
            'RESPIRATORY'
          );
        END IF;
      END $$;
    `);

    // 2. Create article_reading_level_enum
    await queryRunner.query(`
      DO $$ BEGIN
        IF NOT EXISTS (SELECT 1 FROM pg_type WHERE typname = 'article_reading_level_enum') THEN
          CREATE TYPE "public"."article_reading_level_enum" AS ENUM(
            'EASY',
            'MEDIUM',
            'ADVANCED'
          );
        END IF;
      END $$;
    `);

    // 3. Create health_article table
    await queryRunner.query(`
      CREATE TABLE IF NOT EXISTS "health_article" (
        "id" uuid NOT NULL DEFAULT uuid_generate_v4(),
        "title" character varying(300) NOT NULL,
        "subtitle" character varying(600),
        "summary" text NOT NULL,
        "body" text NOT NULL,
        "category" "public"."article_category_enum" NOT NULL DEFAULT 'GENERAL',
        "readingLevel" "public"."article_reading_level_enum" NOT NULL DEFAULT 'EASY',
        "slug" character varying(350) NOT NULL,
        "coverImageUrl" text,
        "readingTimeMinutes" integer NOT NULL DEFAULT 3,
        "tags" text,
        "isPublished" boolean NOT NULL DEFAULT false,
        "expiresAt" TIMESTAMP WITH TIME ZONE,
        "authorId" uuid,
        "createdAt" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
        "updatedAt" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
        CONSTRAINT "PK_health_article" PRIMARY KEY ("id"),
        CONSTRAINT "UQ_health_article_slug" UNIQUE ("slug")
      );
    `);

    // 4. Create indexes
    await queryRunner.query(`
      CREATE INDEX IF NOT EXISTS "IDX_health_article_category"
        ON "health_article" ("category");
    `);

    await queryRunner.query(`
      CREATE INDEX IF NOT EXISTS "IDX_health_article_isPublished"
        ON "health_article" ("isPublished");
    `);

    await queryRunner.query(`
      CREATE INDEX IF NOT EXISTS "IDX_health_article_authorId"
        ON "health_article" ("authorId");
    `);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`DROP INDEX IF EXISTS "IDX_health_article_authorId";`);
    await queryRunner.query(`DROP INDEX IF EXISTS "IDX_health_article_isPublished";`);
    await queryRunner.query(`DROP INDEX IF EXISTS "IDX_health_article_category";`);
    await queryRunner.query(`DROP TABLE IF EXISTS "health_article";`);
    await queryRunner.query(`DROP TYPE IF EXISTS "public"."article_reading_level_enum";`);
    await queryRunner.query(`DROP TYPE IF EXISTS "public"."article_category_enum";`);
  }
}
