import { MigrationInterface, QueryRunner } from 'typeorm';

export class BillingAndTemplates1786912624304 implements MigrationInterface {
  name = 'BillingAndTemplates1786912624304';

  public async up(queryRunner: QueryRunner): Promise<void> {
    // 1. Drop noisy indices that TypeORM wants to rename
    await queryRunner.query(
      `ALTER TABLE "radiology_result_share" DROP CONSTRAINT IF EXISTS "radiology_result_share_result_id_fkey"`,
    );
    await queryRunner.query(
      `ALTER TABLE "radiology_result_share" DROP CONSTRAINT IF EXISTS "radiology_result_share_order_id_fkey"`,
    );
    await queryRunner.query(
      `DROP INDEX IF EXISTS "public"."IDX_template_clinic"`,
    );
    await queryRunner.query(
      `DROP INDEX IF EXISTS "public"."UQ_radiology_result_order"`,
    );
    await queryRunner.query(
      `DROP INDEX IF EXISTS "public"."IDX_share_with_clinic"`,
    );
    await queryRunner.query(
      `ALTER TABLE "radiology_result_share" DROP CONSTRAINT IF EXISTS "UQ_result_share_clinic"`,
    );

    // 2. Add missing order_id to billing_invoice safely
    await queryRunner.query(
      `ALTER TABLE "billing_invoice" ADD COLUMN IF NOT EXISTS "order_id" uuid`,
    );
    await queryRunner.query(`
            DO $$ BEGIN
                IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'UQ_07679105c0d699bdcb8fac88daf') THEN
                    ALTER TABLE "billing_invoice" ADD CONSTRAINT "UQ_07679105c0d699bdcb8fac88daf" UNIQUE ("order_id");
                END IF;
            END $$;
        `);

    // 3. Convert report_template.modality_type to enum safely
    await queryRunner.query(`
            DO $$ BEGIN
                CREATE TYPE "public"."report_template_modality_type_enum" AS ENUM('XRAY', 'CT', 'MRI', 'ULTRASOUND', 'MAMMOGRAPHY', 'PET', 'NUCLEAR', 'FLUOROSCOPY', 'DEXA', 'OTHER');
            EXCEPTION
                WHEN duplicate_object THEN null;
            END $$;
        `);
    await queryRunner.query(`
            DO $$ BEGIN
                IF EXISTS (SELECT 1 FROM information_schema.columns WHERE table_name='report_template' AND column_name='modality_type' AND data_type='character varying') THEN
                    ALTER TABLE "report_template" ALTER COLUMN "modality_type" TYPE "public"."report_template_modality_type_enum" USING "modality_type"::"text"::"public"."report_template_modality_type_enum";
                ELSIF NOT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_name='report_template' AND column_name='modality_type') THEN
                    ALTER TABLE "report_template" ADD COLUMN "modality_type" "public"."report_template_modality_type_enum";
                END IF;
            END $$;
        `);

    // 4. Update mwl_sync_status enum safely
    await queryRunner.query(`
            DO $$ BEGIN
                CREATE TYPE "public"."ancillary_order_mwl_sync_status_enum" AS ENUM('PENDING', 'SYNCED', 'FAILED');
            EXCEPTION
                WHEN duplicate_object THEN null;
            END $$;
        `);
    await queryRunner.query(`
            DO $$ BEGIN
                IF EXISTS (SELECT 1 FROM information_schema.columns WHERE table_name='ancillary_order' AND column_name='mwl_sync_status' AND data_type='character varying') THEN
                    ALTER TABLE "ancillary_order" ALTER COLUMN "mwl_sync_status" DROP DEFAULT;
                    ALTER TABLE "ancillary_order" ALTER COLUMN "mwl_sync_status" TYPE "public"."ancillary_order_mwl_sync_status_enum" USING "mwl_sync_status"::"text"::"public"."ancillary_order_mwl_sync_status_enum";
                    ALTER TABLE "ancillary_order" ALTER COLUMN "mwl_sync_status" SET DEFAULT 'PENDING';
                ELSIF NOT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_name='ancillary_order' AND column_name='mwl_sync_status') THEN
                    ALTER TABLE "ancillary_order" ADD COLUMN "mwl_sync_status" "public"."ancillary_order_mwl_sync_status_enum" DEFAULT 'PENDING';
                END IF;
            END $$;
        `);

    // 5. Re-create indices
    await queryRunner.query(
      `CREATE INDEX IF NOT EXISTS "IDX_329d9b587486f9edef8d1d065f" ON "report_template" ("clinic_id") `,
    );
    await queryRunner.query(
      `CREATE INDEX IF NOT EXISTS "IDX_d10b73eb8451cdf6c86e970b35" ON "report_template" ("clinic_id", "modality_type") `,
    );
    await queryRunner.query(
      `CREATE INDEX IF NOT EXISTS "IDX_8d228fc05d873c4a7d36b488b6" ON "radiology_result_share" ("result_id") `,
    );
    await queryRunner.query(
      `CREATE INDEX IF NOT EXISTS "IDX_bdcf3263defa7e264ae85df13b" ON "radiology_result_share" ("order_id") `,
    );
    await queryRunner.query(
      `CREATE INDEX IF NOT EXISTS "IDX_0089b3980894adfa8bd3f3739c" ON "radiology_result_share" ("shared_with_clinic_id") `,
    );
    await queryRunner.query(
      `CREATE UNIQUE INDEX IF NOT EXISTS "IDX_d020b449cd584267a34358069e" ON "radiology_result_share" ("result_id", "shared_with_clinic_id") `,
    );
    await queryRunner.query(
      `CREATE INDEX IF NOT EXISTS "IDX_07679105c0d699bdcb8fac88da" ON "billing_invoice" ("order_id") `,
    );

    // 6. Fix idx_invoice_item_source
    await queryRunner.query(
      `DROP INDEX IF EXISTS "public"."idx_invoice_item_source"`,
    );
    await queryRunner.query(
      `DROP INDEX IF EXISTS "public"."IDX_invoice_item_source"`,
    );
    await queryRunner.query(
      `CREATE UNIQUE INDEX IF NOT EXISTS "idx_invoice_item_source" ON "billing_invoice_item" ("invoice_id", "source_type", "source_id") WHERE (source_id IS NOT NULL)`,
    );

    // 7. Add back FK constraints
    await queryRunner.query(`
            DO $$ BEGIN
                IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'FK_8d228fc05d873c4a7d36b488b6d') THEN
                    ALTER TABLE "radiology_result_share" ADD CONSTRAINT "FK_8d228fc05d873c4a7d36b488b6d" FOREIGN KEY ("result_id") REFERENCES "radiology_result"("id") ON DELETE CASCADE ON UPDATE NO ACTION;
                END IF;
            END $$;
        `);
    await queryRunner.query(`
            DO $$ BEGIN
                IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'FK_bdcf3263defa7e264ae85df13b7') THEN
                    ALTER TABLE "radiology_result_share" ADD CONSTRAINT "FK_bdcf3263defa7e264ae85df13b7" FOREIGN KEY ("order_id") REFERENCES "ancillary_order"("id") ON DELETE CASCADE ON UPDATE NO ACTION;
                END IF;
            END $$;
        `);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `ALTER TABLE "radiology_result_share" DROP CONSTRAINT "FK_bdcf3263defa7e264ae85df13b7"`,
    );
    await queryRunner.query(
      `ALTER TABLE "radiology_result_share" DROP CONSTRAINT "FK_8d228fc05d873c4a7d36b488b6d"`,
    );
    await queryRunner.query(
      `DROP INDEX "public"."IDX_07679105c0d699bdcb8fac88da"`,
    );
    await queryRunner.query(
      `DROP INDEX "public"."IDX_d020b449cd584267a34358069e"`,
    );
    await queryRunner.query(
      `DROP INDEX "public"."IDX_0089b3980894adfa8bd3f3739c"`,
    );
    await queryRunner.query(
      `DROP INDEX "public"."IDX_bdcf3263defa7e264ae85df13b"`,
    );
    await queryRunner.query(
      `DROP INDEX "public"."IDX_8d228fc05d873c4a7d36b488b6"`,
    );
    await queryRunner.query(
      `DROP INDEX "public"."IDX_d10b73eb8451cdf6c86e970b35"`,
    );
    await queryRunner.query(
      `DROP INDEX "public"."IDX_329d9b587486f9edef8d1d065f"`,
    );
    await queryRunner.query(
      `ALTER TABLE "notification_quiet_hours" ALTER COLUMN "endTime" SET DEFAULT '07:00:00'`,
    );
    await queryRunner.query(
      `ALTER TABLE "notification_quiet_hours" ALTER COLUMN "startTime" SET DEFAULT '22:00:00'`,
    );
    await queryRunner.query(
      `CREATE TYPE "public"."mwl_sync_status_enum_old" AS ENUM('FAILED', 'PENDING', 'SYNCED')`,
    );
    await queryRunner.query(
      `ALTER TABLE "ancillary_order" ALTER COLUMN "mwl_sync_status" DROP DEFAULT`,
    );
    await queryRunner.query(
      `ALTER TABLE "ancillary_order" ALTER COLUMN "mwl_sync_status" TYPE "public"."mwl_sync_status_enum_old" USING "mwl_sync_status"::"text"::"public"."mwl_sync_status_enum_old"`,
    );
    await queryRunner.query(
      `ALTER TABLE "ancillary_order" ALTER COLUMN "mwl_sync_status" SET DEFAULT 'PENDING'`,
    );
    await queryRunner.query(
      `DROP TYPE "public"."ancillary_order_mwl_sync_status_enum"`,
    );
    await queryRunner.query(
      `ALTER TYPE "public"."mwl_sync_status_enum_old" RENAME TO "mwl_sync_status_enum"`,
    );
    await queryRunner.query(
      `ALTER TABLE "report_template" DROP COLUMN "modality_type"`,
    );
    await queryRunner.query(
      `DROP TYPE "public"."report_template_modality_type_enum"`,
    );
    await queryRunner.query(
      `ALTER TABLE "report_template" ADD "modality_type" character varying(50)`,
    );
    await queryRunner.query(
      `ALTER TABLE "appointment_day" ALTER COLUMN "slotDuration" SET DEFAULT '00:30:00'`,
    );
    await queryRunner.query(
      `ALTER TABLE "doctor_availability" ALTER COLUMN "slotDuration" SET DEFAULT '00:30:00'`,
    );
    await queryRunner.query(
      `ALTER TABLE "clinic_branch" ALTER COLUMN "appointmentDuration" SET DEFAULT '00:30:00'`,
    );
    await queryRunner.query(
      `ALTER TABLE "billing_invoice" DROP CONSTRAINT "UQ_07679105c0d699bdcb8fac88daf"`,
    );
    await queryRunner.query(
      `ALTER TABLE "billing_invoice" DROP COLUMN "order_id"`,
    );
    await queryRunner.query(
      `ALTER TABLE "radiology_result_share" ADD CONSTRAINT "UQ_result_share_clinic" UNIQUE ("result_id", "shared_with_clinic_id")`,
    );
    await queryRunner.query(`DROP INDEX "public"."idx_invoice_item_source"`);
    await queryRunner.query(
      `CREATE UNIQUE INDEX "IDX_invoice_item_source" ON "billing_invoice_item" ("invoice_id", "source_type", "source_id") WHERE (source_id IS NOT NULL)`,
    );
    await queryRunner.query(
      `CREATE INDEX "IDX_share_with_clinic" ON "radiology_result_share" ("shared_with_clinic_id") `,
    );
    await queryRunner.query(
      `CREATE UNIQUE INDEX "UQ_radiology_result_order" ON "radiology_result" ("order_id") `,
    );
    await queryRunner.query(
      `CREATE INDEX "IDX_template_clinic" ON "report_template" ("clinic_id", "modality_type") `,
    );
    await queryRunner.query(
      `ALTER TABLE "radiology_result_share" ADD CONSTRAINT "radiology_result_share_order_id_fkey" FOREIGN KEY ("order_id") REFERENCES "ancillary_order"("id") ON DELETE CASCADE ON UPDATE NO ACTION`,
    );
    await queryRunner.query(
      `ALTER TABLE "radiology_result_share" ADD CONSTRAINT "radiology_result_share_result_id_fkey" FOREIGN KEY ("result_id") REFERENCES "radiology_result"("id") ON DELETE CASCADE ON UPDATE NO ACTION`,
    );
  }
}
