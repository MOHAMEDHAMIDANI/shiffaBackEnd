import { MigrationInterface, QueryRunner } from 'typeorm';

export class CreateMedicalCatalog1789400000000 implements MigrationInterface {
  name = 'CreateMedicalCatalog1789400000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    // 1. Enable required extensions for UUID generation and fast similarity / fuzzy queries
    await queryRunner.query(`CREATE EXTENSION IF NOT EXISTS "uuid-ossp";`);
    await queryRunner.query(`CREATE EXTENSION IF NOT EXISTS pg_trgm;`);

    // 2. Create catalog_item_type_enum
    await queryRunner.query(`
      DO $$ BEGIN
        IF NOT EXISTS (SELECT 1 FROM pg_type WHERE typname = 'catalog_item_type_enum') THEN
          CREATE TYPE "public"."catalog_item_type_enum" AS ENUM(
            'DIAGNOSIS',
            'LAB_PANEL',
            'RADIOLOGY_PROTOCOL',
            'LETTER_TEMPLATE',
            'CHRONIC_CONDITION'
          );
        END IF;
      END $$;
    `);

    // 3. Create medical_catalog_status_enum
    await queryRunner.query(`
      DO $$ BEGIN
        IF NOT EXISTS (SELECT 1 FROM pg_type WHERE typname = 'medical_catalog_status_enum') THEN
          CREATE TYPE "public"."medical_catalog_status_enum" AS ENUM('ACTIVE', 'ARCHIVED');
        END IF;
      END $$;
    `);

    // 4. Create medical_catalog table
    await queryRunner.query(`
      CREATE TABLE IF NOT EXISTS "medical_catalog" (
        "id" uuid NOT NULL DEFAULT uuid_generate_v4(),
        "type" "public"."catalog_item_type_enum" NOT NULL,
        "code" character varying(50),
        "code_system" character varying(20),
        "labelFr" text NOT NULL,
        "labelAr" text,
        "labelEn" text,
        "synonyms" jsonb DEFAULT '[]',
        "payload" jsonb DEFAULT '{}',
        "category" character varying(100),
        "status" "public"."medical_catalog_status_enum" NOT NULL DEFAULT 'ACTIVE',
        "isActive" boolean NOT NULL DEFAULT true,
        "search_text" text,
        "createdAt" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
        "updatedAt" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
        CONSTRAINT "PK_medical_catalog" PRIMARY KEY ("id")
      );
    `);

    // 5. Indexes for medical_catalog
    await queryRunner.query(
      `CREATE INDEX IF NOT EXISTS "IDX_medical_catalog_type_isActive" ON "medical_catalog" ("type", "isActive");`,
    );
    await queryRunner.query(
      `CREATE INDEX IF NOT EXISTS "IDX_medical_catalog_type" ON "medical_catalog" ("type");`,
    );
    await queryRunner.query(
      `CREATE INDEX IF NOT EXISTS "IDX_medical_catalog_labelFr" ON "medical_catalog" ("labelFr");`,
    );
    await queryRunner.query(
      `CREATE INDEX IF NOT EXISTS "IDX_medical_catalog_isActive" ON "medical_catalog" ("isActive");`,
    );
    await queryRunner.query(
      `CREATE UNIQUE INDEX IF NOT EXISTS "UQ_medical_catalog_type_system_code" ON "medical_catalog" ("type", "code_system", "code") WHERE "code" IS NOT NULL;`,
    );
    await queryRunner.query(
      `CREATE INDEX IF NOT EXISTS "IDX_medical_catalog_search_text_trgm" ON "medical_catalog" USING gin ("search_text" gin_trgm_ops);`,
    );
    await queryRunner.query(
      `CREATE INDEX IF NOT EXISTS "IDX_medical_catalog_labelFr_trgm" ON "medical_catalog" USING gin ("labelFr" gin_trgm_ops);`,
    );

    // 6. Create clinic_catalog_item table
    await queryRunner.query(`
      CREATE TABLE IF NOT EXISTS "clinic_catalog_item" (
        "id" uuid NOT NULL DEFAULT uuid_generate_v4(),
        "clinicId" uuid NOT NULL,
        "createdBy" uuid,
        "type" "public"."catalog_item_type_enum" NOT NULL,
        "code" character varying(50),
        "code_system" character varying(20),
        "labelFr" text NOT NULL,
        "labelAr" text,
        "synonyms" jsonb DEFAULT '[]',
        "payload" jsonb DEFAULT '{}',
        "category" character varying(100),
        "isActive" boolean NOT NULL DEFAULT true,
        "usageCount" integer NOT NULL DEFAULT 0,
        "search_text" text,
        "createdAt" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
        "updatedAt" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
        CONSTRAINT "PK_clinic_catalog_item" PRIMARY KEY ("id")
      );
    `);

    // 7. Indexes for clinic_catalog_item
    await queryRunner.query(
      `CREATE INDEX IF NOT EXISTS "IDX_clinic_catalog_clinic_type_active" ON "clinic_catalog_item" ("clinicId", "type", "isActive");`,
    );
    await queryRunner.query(
      `CREATE INDEX IF NOT EXISTS "IDX_clinic_catalog_clinicId" ON "clinic_catalog_item" ("clinicId");`,
    );
    await queryRunner.query(
      `CREATE INDEX IF NOT EXISTS "IDX_clinic_catalog_createdBy" ON "clinic_catalog_item" ("createdBy");`,
    );
    await queryRunner.query(
      `CREATE INDEX IF NOT EXISTS "IDX_clinic_catalog_isActive" ON "clinic_catalog_item" ("isActive");`,
    );
    await queryRunner.query(
      `CREATE UNIQUE INDEX IF NOT EXISTS "UQ_clinic_catalog_clinic_type_label" ON "clinic_catalog_item" ("clinicId", "type", "labelFr");`,
    );
    await queryRunner.query(
      `CREATE INDEX IF NOT EXISTS "IDX_clinic_catalog_search_text_trgm" ON "clinic_catalog_item" USING gin ("search_text" gin_trgm_ops);`,
    );
    await queryRunner.query(
      `CREATE INDEX IF NOT EXISTS "IDX_clinic_catalog_labelFr_trgm" ON "clinic_catalog_item" USING gin ("labelFr" gin_trgm_ops);`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`DROP TABLE IF EXISTS "clinic_catalog_item";`);
    await queryRunner.query(`DROP TABLE IF EXISTS "medical_catalog";`);
    await queryRunner.query(
      `DROP TYPE IF EXISTS "public"."medical_catalog_status_enum";`,
    );
    await queryRunner.query(
      `DROP TYPE IF EXISTS "public"."catalog_item_type_enum";`,
    );
  }
}
