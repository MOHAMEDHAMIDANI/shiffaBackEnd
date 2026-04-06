import { MigrationInterface, QueryRunner } from "typeorm";

export class MedicationRefactor1710984000000 implements MigrationInterface {
    name = 'MedicationRefactor1710984000000'

    public async up(queryRunner: QueryRunner): Promise<void> {
        // 1. Ensure UUID extension exists
        await queryRunner.query(`CREATE EXTENSION IF NOT EXISTS "uuid-ossp"`);
        console.log('Ensured uuid-ossp extension exists');
        // 2. Alter medication_catalog columns to TEXT
        await queryRunner.query(`ALTER TABLE "medication_catalog" ALTER COLUMN "dci" TYPE TEXT`);
        await queryRunner.query(`ALTER TABLE "medication_catalog" ALTER COLUMN "nom_de_marque" TYPE TEXT`);
        await queryRunner.query(`ALTER TABLE "medication_catalog" ALTER COLUMN "forme" TYPE TEXT`);
        await queryRunner.query(`ALTER TABLE "medication_catalog" ALTER COLUMN "dosage" TYPE TEXT`);
        await queryRunner.query(`ALTER TABLE "medication_catalog" ALTER COLUMN "conditionnement" TYPE TEXT`);
        await queryRunner.query(`ALTER TABLE "medication_catalog" ALTER COLUMN "laboratoire" TYPE TEXT`);
        await queryRunner.query(`ALTER TABLE "medication_catalog" ALTER COLUMN "pays" TYPE TEXT`);
        await queryRunner.query(`ALTER TABLE "medication_catalog" ALTER COLUMN "liste_toxico" TYPE TEXT`);

        // 1. Rename doctor_medication table if it exists, or create clinic_medication
        await queryRunner.query(`
            DO $$ 
            BEGIN
                IF EXISTS (SELECT FROM pg_tables WHERE schemaname = 'public' AND tablename  = 'doctor_medication') THEN
                    ALTER TABLE "doctor_medication" RENAME TO "clinic_medication";
                    ALTER TABLE "clinic_medication" RENAME COLUMN "doctorId" TO "clinicId";
                    ALTER TABLE "clinic_medication" ADD COLUMN "createdBy" uuid;
                    
                    -- Rename PK constraint if it exists
                    IF EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'PK_doctor_medication') THEN
                        ALTER TABLE "clinic_medication" RENAME CONSTRAINT "PK_doctor_medication" TO "PK_clinic_medication";
                    END IF;

                    -- Only rename index if it exists
                    IF EXISTS (SELECT 1 FROM pg_indexes WHERE indexname = 'IDX_doctor_medication_doctorId') THEN
                        ALTER INDEX "IDX_doctor_medication_doctorId" RENAME TO "IDX_clinic_medication_clinicId";
                    ELSE
                        CREATE INDEX "IDX_clinic_medication_clinicId" ON "clinic_medication" ("clinicId");
                    END IF;
                ELSE
                    CREATE TABLE "clinic_medication" (
                        "id" uuid NOT NULL DEFAULT uuid_generate_v4(),
                        "clinicId" uuid NOT NULL,
                        "createdBy" uuid,
                        "dci" text,
                        "nom_de_marque" text,
                        "forme" text,
                        "dosage" text,
                        "conditionnement" text,
                        "laboratoire" text,
                        "isActive" boolean NOT NULL DEFAULT true,
                        "createdAt" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
                        "updatedAt" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
                        CONSTRAINT "PK_clinic_medication" PRIMARY KEY ("id")
                    );
                    CREATE INDEX "IDX_clinic_medication_clinicId" ON "clinic_medication" ("clinicId");
                END IF;
            END $$;
        `);
        console.log('Medication refactor migration completed');
    }
    public async down(queryRunner: QueryRunner): Promise<void> {
        await queryRunner.query(`DROP TABLE IF EXISTS "clinic_medication"`);
        // Note: We don't revert TEXT back to VARCHAR as TEXT is more flexible
    }

}
