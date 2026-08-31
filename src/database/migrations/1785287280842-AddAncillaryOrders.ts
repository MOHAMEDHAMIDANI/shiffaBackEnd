import { MigrationInterface, QueryRunner } from 'typeorm';

export class AddAncillaryOrders1785287280842 implements MigrationInterface {
  name = 'AddAncillaryOrders1785287280842';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `ALTER TABLE "lab_result" DROP CONSTRAINT IF EXISTS "FK_08619a427d9cc70a0721e747906"`,
    );
    await queryRunner.query(
      `DROP INDEX IF EXISTS "public"."IDX_08619a427d9cc70a0721e74790"`,
    );
    // Create or extend facility_service_type_enum — idempotent
    await queryRunner.query(`
            DO $$ BEGIN
                IF NOT EXISTS (SELECT 1 FROM pg_type WHERE typname = 'facility_service_type_enum') THEN
                    CREATE TYPE "public"."facility_service_type_enum" AS ENUM('PHARMACY', 'LABORATORY', 'RADIOLOGY', 'PATIENT_DOCUMENT_REQUEST');
                ELSE
                    BEGIN
                        ALTER TYPE "public"."facility_service_type_enum" ADD VALUE IF NOT EXISTS 'PATIENT_DOCUMENT_REQUEST';
                    EXCEPTION WHEN others THEN NULL;
                    END;
                END IF;
            END $$;
        `);
    await queryRunner.query(
      `CREATE TABLE IF NOT EXISTS "facility_service" ("id" uuid NOT NULL DEFAULT uuid_generate_v4(), "type" "public"."facility_service_type_enum" NOT NULL, "name" character varying(200) NOT NULL, "parent_clinic_id" uuid, "owner_id" uuid, "branch_id" uuid, "is_internal" boolean NOT NULL DEFAULT false, "config" jsonb, "dicom_config" jsonb, "is_active" boolean NOT NULL DEFAULT true, "is_verified" boolean NOT NULL DEFAULT false, "address" character varying(300), "latitude" numeric(10,6), "longitude" numeric(10,6), "created_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), "updated_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), "deleted_at" TIMESTAMP WITH TIME ZONE, CONSTRAINT "PK_2eb2e043a834b9c43f06013552a" PRIMARY KEY ("id"))`,
    );
    await queryRunner.query(
      `CREATE INDEX IF NOT EXISTS "IDX_f53e18fddfff098dc86d0117fd" ON "facility_service" ("parent_clinic_id") `,
    );
    await queryRunner.query(
      `CREATE INDEX IF NOT EXISTS "IDX_416270bfcbd1054e50765f765b" ON "facility_service" ("owner_id") `,
    );
    await queryRunner.query(`
            DO $$ BEGIN
                IF NOT EXISTS (SELECT 1 FROM pg_type WHERE typname = 'ancillary_order_type_enum') THEN
                    CREATE TYPE "public"."ancillary_order_type_enum" AS ENUM('LAB', 'RADIOLOGY', 'PHARMACY', 'PHYSIO', 'NUTRITION', 'PATIENT_DOCUMENT_REQUEST', 'OTHER');
                END IF;
            END $$;
        `);
    await queryRunner.query(`
            DO $$ BEGIN
                IF NOT EXISTS (SELECT 1 FROM pg_type WHERE typname = 'ancillary_order_status_enum') THEN
                    CREATE TYPE "public"."ancillary_order_status_enum" AS ENUM('DRAFT', 'SCHEDULED', 'SUBMITTED', 'RECEIVED', 'IN_PROGRESS', 'RESULT_READY', 'COMPLETED', 'REJECTED', 'CANCELLED');
                END IF;
            END $$;
        `);
    await queryRunner.query(`
            DO $$ BEGIN
                IF NOT EXISTS (SELECT 1 FROM pg_type WHERE typname = 'ancillary_order_priority_enum') THEN
                    CREATE TYPE "public"."ancillary_order_priority_enum" AS ENUM('ROUTINE', 'URGENT', 'STAT', 'EMERGENCY');
                END IF;
            END $$;
        `);
    await queryRunner.query(`
            DO $$ BEGIN
                IF NOT EXISTS (SELECT 1 FROM pg_type WHERE typname = 'ancillary_order_destination_mode_enum') THEN
                    CREATE TYPE "public"."ancillary_order_destination_mode_enum" AS ENUM('INTERNAL', 'EXTERNAL', 'PATIENT');
                END IF;
            END $$;
        `);
    await queryRunner.query(
      `CREATE TABLE IF NOT EXISTS "ancillary_order" ("id" uuid NOT NULL DEFAULT uuid_generate_v4(), "accession_number" character varying(50) NOT NULL, "type" "public"."ancillary_order_type_enum" NOT NULL, "status" "public"."ancillary_order_status_enum" NOT NULL DEFAULT 'DRAFT', "priority" "public"."ancillary_order_priority_enum" NOT NULL DEFAULT 'ROUTINE', "destination_mode" "public"."ancillary_order_destination_mode_enum" NOT NULL, "patient_id" uuid NOT NULL, "visit_id" uuid, "requester_id" uuid NOT NULL, "clinic_id" uuid, "branch_id" uuid, "facility_service_id" uuid, "external_destination_name" character varying(200), "external_qr_token" character varying(100), "clinical_indication" text, "special_instructions" text, "is_stat" boolean NOT NULL DEFAULT false, "scheduled_for" TIMESTAMP WITH TIME ZONE, "result_acknowledged_at" TIMESTAMP WITH TIME ZONE, "cancelled_by_id" uuid, "cancellation_reason" text, "created_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), "updated_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), CONSTRAINT "UQ_08de71a8a1066b13bd37f48a8f3" UNIQUE ("accession_number"), CONSTRAINT "PK_d3ae787716b8deb077e3d66aa7c" PRIMARY KEY ("id"))`,
    );
    await queryRunner.query(
      `CREATE INDEX IF NOT EXISTS "IDX_0ccfc1900e46ad1c9212dc358f" ON "ancillary_order" ("status") `,
    );
    await queryRunner.query(
      `CREATE INDEX IF NOT EXISTS "IDX_b0051aee6dac2a094ee5ca3dc0" ON "ancillary_order" ("patient_id") `,
    );
    await queryRunner.query(
      `CREATE INDEX IF NOT EXISTS "IDX_618c48d11910a5c5dffc596265" ON "ancillary_order" ("facility_service_id") `,
    );
    await queryRunner.query(
      `CREATE INDEX IF NOT EXISTS "IDX_2fe82b54fdacac7f8566094b02" ON "ancillary_order" ("status", "type") `,
    );
    await queryRunner.query(`
            DO $$ BEGIN
                IF NOT EXISTS (SELECT 1 FROM pg_type WHERE typname = 'radiology_result_report_status_enum') THEN
                    CREATE TYPE "public"."radiology_result_report_status_enum" AS ENUM('DRAFT', 'PRELIMINARY', 'FINAL', 'ADDENDUM');
                END IF;
            END $$;
        `);
    await queryRunner.query(
      `CREATE TABLE IF NOT EXISTS "radiology_result" ("id" uuid NOT NULL DEFAULT uuid_generate_v4(), "order_id" uuid NOT NULL, "radiologist_id" uuid, "technician_id" uuid, "study_date" TIMESTAMP WITH TIME ZONE, "dicom_study_instance_uid" character varying(255), "dicom_series_count" integer NOT NULL DEFAULT '0', "dicom_image_count" integer NOT NULL DEFAULT '0', "findings" text, "impression" text, "recommendations" text, "report_status" "public"."radiology_result_report_status_enum" NOT NULL DEFAULT 'DRAFT', "report_pdf_url" text, "is_critical" boolean NOT NULL DEFAULT false, "critical_finding_note" text, "finalized_at" TIMESTAMP WITH TIME ZONE, "addendum_text" text, "addendum_at" TIMESTAMP WITH TIME ZONE, "created_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), "updated_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), CONSTRAINT "UQ_26a904f34a67486fecd107b6bcd" UNIQUE ("order_id"), CONSTRAINT "REL_26a904f34a67486fecd107b6bc" UNIQUE ("order_id"), CONSTRAINT "PK_721244b7a72f21c132663eb574d" PRIMARY KEY ("id"))`,
    );
    await queryRunner.query(
      `CREATE INDEX IF NOT EXISTS "IDX_26a904f34a67486fecd107b6bc" ON "radiology_result" ("order_id") `,
    );
    await queryRunner.query(
      `CREATE TABLE IF NOT EXISTS "patient_document_request" ("id" uuid NOT NULL DEFAULT uuid_generate_v4(), "order_id" uuid NOT NULL, "requestTitle" character varying(255) NOT NULL, "instructions" text, "due_date" TIMESTAMP WITH TIME ZONE, "uploaded_file_url" text, "uploaded_at" TIMESTAMP WITH TIME ZONE, CONSTRAINT "UQ_50ad0d147a6eb5811537d7d0547" UNIQUE ("order_id"), CONSTRAINT "REL_50ad0d147a6eb5811537d7d054" UNIQUE ("order_id"), CONSTRAINT "PK_0c37a60c34b84f7490fdde9b442" PRIMARY KEY ("id"))`,
    );
    await queryRunner.query(
      `CREATE INDEX IF NOT EXISTS "IDX_50ad0d147a6eb5811537d7d054" ON "patient_document_request" ("order_id") `,
    );
    await queryRunner.query(
      `CREATE TABLE IF NOT EXISTS "pharmacy_order_detail" ("id" uuid NOT NULL DEFAULT uuid_generate_v4(), "order_id" uuid NOT NULL, "prescription_id" uuid, "dispensing_notes" text, "substitution_allowed" boolean NOT NULL DEFAULT true, CONSTRAINT "UQ_26031ee6b9d1a109ac709c862d6" UNIQUE ("order_id"), CONSTRAINT "REL_26031ee6b9d1a109ac709c862d" UNIQUE ("order_id"), CONSTRAINT "PK_600368726df279bd12e1d7c5376" PRIMARY KEY ("id"))`,
    );
    await queryRunner.query(
      `CREATE INDEX IF NOT EXISTS "IDX_26031ee6b9d1a109ac709c862d" ON "pharmacy_order_detail" ("order_id") `,
    );
    await queryRunner.query(`
            DO $$ BEGIN
                IF NOT EXISTS (SELECT 1 FROM pg_type WHERE typname = 'radiology_order_detail_modality_enum') THEN
                    CREATE TYPE "public"."radiology_order_detail_modality_enum" AS ENUM('XRAY', 'CT', 'MRI', 'ULTRASOUND', 'MAMMOGRAPHY', 'PET', 'NUCLEAR', 'FLUOROSCOPY', 'DEXA', 'OTHER');
                END IF;
            END $$;
        `);
    await queryRunner.query(
      `CREATE TABLE IF NOT EXISTS "radiology_order_detail" ("id" uuid NOT NULL DEFAULT uuid_generate_v4(), "order_id" uuid NOT NULL, "modality" "public"."radiology_order_detail_modality_enum" NOT NULL, "body_region" character varying(150) NOT NULL, "laterality" character varying(50), "contrast_required" boolean NOT NULL DEFAULT false, "contrast_agent" character varying(100), "contrast_allergies_checked" boolean NOT NULL DEFAULT false, "pregnancy_screened" boolean NOT NULL DEFAULT false, "creatinine_level" numeric(5,2), "clinical_history_summary" text, "prior_imaging_available" boolean NOT NULL DEFAULT false, "prior_imaging_notes" text, "transport_required" boolean NOT NULL DEFAULT false, "transport_mode" character varying(50), "protocol_override" text, CONSTRAINT "UQ_199bd0bafa546fd39da95854d0d" UNIQUE ("order_id"), CONSTRAINT "REL_199bd0bafa546fd39da95854d0" UNIQUE ("order_id"), CONSTRAINT "PK_c411ee13c1719ace823f2daf117" PRIMARY KEY ("id"))`,
    );
    await queryRunner.query(
      `CREATE INDEX IF NOT EXISTS "IDX_199bd0bafa546fd39da95854d0" ON "radiology_order_detail" ("order_id") `,
    );
    await queryRunner.query(
      `CREATE TABLE IF NOT EXISTS "lab_order_detail" ("id" uuid NOT NULL DEFAULT uuid_generate_v4(), "order_id" uuid NOT NULL, "requestedTests" jsonb NOT NULL DEFAULT '[]', "specimen_type" character varying(50), "collection_method" character varying(50), "fasting_required" boolean NOT NULL DEFAULT false, "estimated_completion" TIMESTAMP WITH TIME ZONE, CONSTRAINT "UQ_43ff28f63859b227661fb1c7094" UNIQUE ("order_id"), CONSTRAINT "REL_43ff28f63859b227661fb1c709" UNIQUE ("order_id"), CONSTRAINT "PK_e2072979e74f685f83ad0cca365" PRIMARY KEY ("id"))`,
    );
    await queryRunner.query(
      `CREATE INDEX IF NOT EXISTS "IDX_43ff28f63859b227661fb1c709" ON "lab_order_detail" ("order_id") `,
    );
    await queryRunner.query(`
            DO $$ BEGIN
                IF EXISTS (SELECT 1 FROM information_schema.columns WHERE table_name='lab_result' AND column_name='pdfUrl') THEN
                    ALTER TABLE "lab_result" RENAME COLUMN "pdfUrl" TO "pdf_url";
                END IF;
                IF EXISTS (SELECT 1 FROM information_schema.columns WHERE table_name='lab_result' AND column_name='hasCriticalValues') THEN
                    ALTER TABLE "lab_result" RENAME COLUMN "hasCriticalValues" TO "has_critical_values";
                END IF;
                IF EXISTS (SELECT 1 FROM information_schema.columns WHERE table_name='lab_result' AND column_name='createdAt') THEN
                    ALTER TABLE "lab_result" RENAME COLUMN "createdAt" TO "created_at";
                END IF;
                IF EXISTS (SELECT 1 FROM information_schema.columns WHERE table_name='lab_result' AND column_name='updatedAt') THEN
                    ALTER TABLE "lab_result" RENAME COLUMN "updatedAt" TO "updated_at";
                END IF;
            END $$;
        `);
    await queryRunner.query(
      `ALTER TABLE "lab_result" DROP COLUMN IF EXISTS "lab_request_id"`,
    );
    await queryRunner.query(
      `ALTER TABLE "lab_result" ADD COLUMN IF NOT EXISTS "order_id" uuid`,
    );
    await queryRunner.query(`
            DO $$ BEGIN
                IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'UQ_0577e4fc7a15627d4daab1c849d') THEN
                    ALTER TABLE "lab_result" ADD CONSTRAINT "UQ_0577e4fc7a15627d4daab1c849d" UNIQUE ("order_id");
                END IF;
            END $$;
        `);
    await queryRunner.query(
      `ALTER TABLE "clinic_branch" ALTER COLUMN "appointmentDuration" SET DEFAULT '30 minutes'`,
    );
    await queryRunner.query(
      `ALTER TABLE "doctor_availability" ALTER COLUMN "slotDuration" SET DEFAULT '30 minutes'`,
    );
    await queryRunner.query(
      `ALTER TABLE "appointment_day" ALTER COLUMN "slotDuration" SET DEFAULT '30 minutes'`,
    );
    // Rename notification_category_enum only if not already renamed
    await queryRunner.query(`
            DO $$ BEGIN
                IF EXISTS (SELECT 1 FROM pg_type WHERE typname = 'notification_category_enum')
                   AND NOT EXISTS (SELECT 1 FROM pg_type WHERE typname = 'notification_category_enum_old') THEN
                    ALTER TYPE "public"."notification_category_enum" RENAME TO "notification_category_enum_old";
                END IF;
            END $$;
        `);
    await queryRunner.query(`
            DO $$ BEGIN
                IF NOT EXISTS (SELECT 1 FROM pg_type WHERE typname = 'notification_category_enum') THEN
                    CREATE TYPE "public"."notification_category_enum" AS ENUM('APPOINTMENT_REMINDER', 'APPOINTMENT_CONFIRMED', 'APPOINTMENT_CANCELLED', 'APPOINTMENT_RESCHEDULED', 'APPOINTMENT_CHECK_IN', 'APPOINTMENT_DOCTOR_READY', 'NEW_MESSAGE', 'NEW_GROUP_MESSAGE', 'VIDEO_CALL_STARTED', 'VIDEO_CALL_REMINDER', 'PRESCRIPTION_READY', 'PRESCRIPTION_UPDATED', 'LAB_RESULTS_READY', 'MEDICAL_RECORD_UPDATED', 'DOCUMENT_SHARED', 'PAYMENT_RECEIVED', 'PAYMENT_DUE', 'INSURANCE_EXPIRING', 'REGISTRATION_COMPLETE', 'PROFILE_UPDATED', 'LEAVE_REQUEST_STATUS', 'NEW_PATIENT_ASSIGNED', 'SCHEDULE_CHANGED', 'CLINIC_ANNOUNCEMENT', 'STOCK_ALERT', 'MAINTENANCE_ALERT', 'SYSTEM_UPDATE', 'SECURITY_ALERT', 'LOGIN_ALERT', 'PASSWORD_CHANGED', 'GENERAL_ALERT', 'QUEUE_TURN_APPROACHING', 'QUEUE_CALLED', 'QUEUE_POSITION_UPDATE', 'QUEUE_TICKET_CANCELLED', 'QUEUE_SESSION_OPENED', 'QUEUE_SESSION_PAUSED', 'QUEUE_SESSION_CLOSED', 'QUEUE_IN_PROGRESS', 'INVOICE_GENERATED', 'INVOICE_FINALIZED', 'PAYMENT_CONFIRMED', 'ADMISSION_CONFIRMED', 'DISCHARGE_READY', 'SUBSCRIPTION_EXPIRY_WARNING', 'SUBSCRIPTION_EXPIRED', 'SUBSCRIPTION_RENEWED', 'COMMUNITY_REQUEST_NEARBY', 'COMMUNITY_REQUEST_RESPONSE', 'CALENDAR_EVENT_REMINDER', 'ORDER_SUBMITTED', 'ORDER_RECEIVED', 'ORDER_IN_PROGRESS', 'ORDER_RESULT_READY', 'ORDER_CRITICAL_FINDING', 'ORDER_REJECTED', 'ORDER_CANCELLED', 'PATIENT_UPLOAD_REQUESTED', 'PATIENT_UPLOAD_COMPLETED');
                END IF;
            END $$;
        `);
    await queryRunner.query(
      `ALTER TABLE "notification" ALTER COLUMN "category" DROP DEFAULT`,
    );
    await queryRunner.query(
      `ALTER TABLE "notification" ALTER COLUMN "category" TYPE "public"."notification_category_enum" USING "category"::"text"::"public"."notification_category_enum"`,
    );
    await queryRunner.query(
      `ALTER TABLE "notification" ALTER COLUMN "category" SET DEFAULT 'GENERAL_ALERT'`,
    );
    await queryRunner.query(
      `DROP TYPE IF EXISTS "public"."notification_category_enum_old"`,
    );
    await queryRunner.query(
      `ALTER TABLE "notification_preference" DROP CONSTRAINT IF EXISTS "UQ_1afa279facdf9628e41b3e8b941"`,
    );
    // Rename notification_preference_category_enum only if not already renamed
    await queryRunner.query(`
            DO $$ BEGIN
                IF EXISTS (SELECT 1 FROM pg_type WHERE typname = 'notification_preference_category_enum')
                   AND NOT EXISTS (SELECT 1 FROM pg_type WHERE typname = 'notification_preference_category_enum_old') THEN
                    ALTER TYPE "public"."notification_preference_category_enum" RENAME TO "notification_preference_category_enum_old";
                END IF;
            END $$;
        `);
    await queryRunner.query(`
            DO $$ BEGIN
                IF NOT EXISTS (SELECT 1 FROM pg_type WHERE typname = 'notification_preference_category_enum') THEN
                    CREATE TYPE "public"."notification_preference_category_enum" AS ENUM('APPOINTMENT_REMINDER', 'APPOINTMENT_CONFIRMED', 'APPOINTMENT_CANCELLED', 'APPOINTMENT_RESCHEDULED', 'APPOINTMENT_CHECK_IN', 'APPOINTMENT_DOCTOR_READY', 'NEW_MESSAGE', 'NEW_GROUP_MESSAGE', 'VIDEO_CALL_STARTED', 'VIDEO_CALL_REMINDER', 'PRESCRIPTION_READY', 'PRESCRIPTION_UPDATED', 'LAB_RESULTS_READY', 'MEDICAL_RECORD_UPDATED', 'DOCUMENT_SHARED', 'PAYMENT_RECEIVED', 'PAYMENT_DUE', 'INSURANCE_EXPIRING', 'REGISTRATION_COMPLETE', 'PROFILE_UPDATED', 'LEAVE_REQUEST_STATUS', 'NEW_PATIENT_ASSIGNED', 'SCHEDULE_CHANGED', 'CLINIC_ANNOUNCEMENT', 'STOCK_ALERT', 'MAINTENANCE_ALERT', 'SYSTEM_UPDATE', 'SECURITY_ALERT', 'LOGIN_ALERT', 'PASSWORD_CHANGED', 'GENERAL_ALERT', 'QUEUE_TURN_APPROACHING', 'QUEUE_CALLED', 'QUEUE_POSITION_UPDATE', 'QUEUE_TICKET_CANCELLED', 'QUEUE_SESSION_OPENED', 'QUEUE_SESSION_PAUSED', 'QUEUE_SESSION_CLOSED', 'QUEUE_IN_PROGRESS', 'INVOICE_GENERATED', 'INVOICE_FINALIZED', 'PAYMENT_CONFIRMED', 'ADMISSION_CONFIRMED', 'DISCHARGE_READY', 'SUBSCRIPTION_EXPIRY_WARNING', 'SUBSCRIPTION_EXPIRED', 'SUBSCRIPTION_RENEWED', 'COMMUNITY_REQUEST_NEARBY', 'COMMUNITY_REQUEST_RESPONSE', 'CALENDAR_EVENT_REMINDER', 'ORDER_SUBMITTED', 'ORDER_RECEIVED', 'ORDER_IN_PROGRESS', 'ORDER_RESULT_READY', 'ORDER_CRITICAL_FINDING', 'ORDER_REJECTED', 'ORDER_CANCELLED', 'PATIENT_UPLOAD_REQUESTED', 'PATIENT_UPLOAD_COMPLETED');
                END IF;
            END $$;
        `);
    await queryRunner.query(
      `ALTER TABLE "notification_preference" ALTER COLUMN "category" TYPE "public"."notification_preference_category_enum" USING "category"::"text"::"public"."notification_preference_category_enum"`,
    );
    await queryRunner.query(
      `DROP TYPE IF EXISTS "public"."notification_preference_category_enum_old"`,
    );
    await queryRunner.query(
      `ALTER TABLE "notification_quiet_hours" ALTER COLUMN "startTime" SET DEFAULT '22:00'`,
    );
    await queryRunner.query(
      `ALTER TABLE "notification_quiet_hours" ALTER COLUMN "endTime" SET DEFAULT '07:00'`,
    );
    await queryRunner.query(
      `CREATE INDEX IF NOT EXISTS "IDX_0577e4fc7a15627d4daab1c849" ON "lab_result" ("order_id") `,
    );
    // NOTE: lab_request_id index removed — column was dropped above (lab module deleted)
    await queryRunner.query(
      `ALTER TABLE "notification_preference" DROP CONSTRAINT IF EXISTS "UQ_1afa279facdf9628e41b3e8b941"`,
    );
    await queryRunner.query(
      `ALTER TABLE "notification_preference" DROP CONSTRAINT IF EXISTS "UQ_1afa279facdf9628e41b3e8b941"`,
    );
    await queryRunner.query(
      `ALTER TABLE "notification_preference" ADD CONSTRAINT "UQ_1afa279facdf9628e41b3e8b941" UNIQUE ("userId", "category")`,
    );
    await queryRunner.query(
      `ALTER TABLE "facility_service" DROP CONSTRAINT IF EXISTS "FK_f53e18fddfff098dc86d0117fd5"`,
    );
    await queryRunner.query(
      `ALTER TABLE "facility_service" DROP CONSTRAINT IF EXISTS "FK_f53e18fddfff098dc86d0117fd5"`,
    );
    await queryRunner.query(
      `ALTER TABLE "facility_service" ADD CONSTRAINT "FK_f53e18fddfff098dc86d0117fd5" FOREIGN KEY ("parent_clinic_id") REFERENCES "clinic"("id") ON DELETE CASCADE ON UPDATE NO ACTION`,
    );
    await queryRunner.query(
      `ALTER TABLE "facility_service" DROP CONSTRAINT IF EXISTS "FK_416270bfcbd1054e50765f765b0"`,
    );
    await queryRunner.query(
      `ALTER TABLE "facility_service" DROP CONSTRAINT IF EXISTS "FK_416270bfcbd1054e50765f765b0"`,
    );
    await queryRunner.query(
      `ALTER TABLE "facility_service" ADD CONSTRAINT "FK_416270bfcbd1054e50765f765b0" FOREIGN KEY ("owner_id") REFERENCES "user"("id") ON DELETE SET NULL ON UPDATE NO ACTION`,
    );
    await queryRunner.query(
      `ALTER TABLE "ancillary_order" DROP CONSTRAINT IF EXISTS "FK_b0051aee6dac2a094ee5ca3dc0c"`,
    );
    await queryRunner.query(
      `ALTER TABLE "ancillary_order" DROP CONSTRAINT IF EXISTS "FK_b0051aee6dac2a094ee5ca3dc0c"`,
    );
    await queryRunner.query(
      `ALTER TABLE "ancillary_order" ADD CONSTRAINT "FK_b0051aee6dac2a094ee5ca3dc0c" FOREIGN KEY ("patient_id") REFERENCES "patient"("id") ON DELETE CASCADE ON UPDATE NO ACTION`,
    );
    await queryRunner.query(
      `ALTER TABLE "ancillary_order" DROP CONSTRAINT IF EXISTS "FK_4bf8761e17b0fc3604981ef1179"`,
    );
    await queryRunner.query(
      `ALTER TABLE "ancillary_order" DROP CONSTRAINT IF EXISTS "FK_4bf8761e17b0fc3604981ef1179"`,
    );
    await queryRunner.query(
      `ALTER TABLE "ancillary_order" ADD CONSTRAINT "FK_4bf8761e17b0fc3604981ef1179" FOREIGN KEY ("visit_id") REFERENCES "visit"("id") ON DELETE SET NULL ON UPDATE NO ACTION`,
    );
    await queryRunner.query(
      `ALTER TABLE "ancillary_order" DROP CONSTRAINT IF EXISTS "FK_d97da39d00134ff528a47a6251e"`,
    );
    await queryRunner.query(
      `ALTER TABLE "ancillary_order" DROP CONSTRAINT IF EXISTS "FK_d97da39d00134ff528a47a6251e"`,
    );
    await queryRunner.query(
      `ALTER TABLE "ancillary_order" ADD CONSTRAINT "FK_d97da39d00134ff528a47a6251e" FOREIGN KEY ("requester_id") REFERENCES "user"("id") ON DELETE NO ACTION ON UPDATE NO ACTION`,
    );
    await queryRunner.query(
      `ALTER TABLE "ancillary_order" DROP CONSTRAINT IF EXISTS "FK_618c48d11910a5c5dffc596265b"`,
    );
    await queryRunner.query(
      `ALTER TABLE "ancillary_order" DROP CONSTRAINT IF EXISTS "FK_618c48d11910a5c5dffc596265b"`,
    );
    await queryRunner.query(
      `ALTER TABLE "ancillary_order" ADD CONSTRAINT "FK_618c48d11910a5c5dffc596265b" FOREIGN KEY ("facility_service_id") REFERENCES "facility_service"("id") ON DELETE SET NULL ON UPDATE NO ACTION`,
    );
    await queryRunner.query(
      `ALTER TABLE "radiology_result" DROP CONSTRAINT IF EXISTS "FK_26a904f34a67486fecd107b6bcd"`,
    );
    await queryRunner.query(
      `ALTER TABLE "radiology_result" DROP CONSTRAINT IF EXISTS "FK_26a904f34a67486fecd107b6bcd"`,
    );
    await queryRunner.query(
      `ALTER TABLE "radiology_result" ADD CONSTRAINT "FK_26a904f34a67486fecd107b6bcd" FOREIGN KEY ("order_id") REFERENCES "ancillary_order"("id") ON DELETE CASCADE ON UPDATE NO ACTION`,
    );
    await queryRunner.query(
      `ALTER TABLE "radiology_result" DROP CONSTRAINT IF EXISTS "FK_f0d9a3d947a36559373e08900f1"`,
    );
    await queryRunner.query(
      `ALTER TABLE "radiology_result" DROP CONSTRAINT IF EXISTS "FK_f0d9a3d947a36559373e08900f1"`,
    );
    await queryRunner.query(
      `ALTER TABLE "radiology_result" ADD CONSTRAINT "FK_f0d9a3d947a36559373e08900f1" FOREIGN KEY ("radiologist_id") REFERENCES "user"("id") ON DELETE SET NULL ON UPDATE NO ACTION`,
    );
    await queryRunner.query(
      `ALTER TABLE "radiology_result" DROP CONSTRAINT IF EXISTS "FK_76f63d53af55466f65b6e3d03e5"`,
    );
    await queryRunner.query(
      `ALTER TABLE "radiology_result" DROP CONSTRAINT IF EXISTS "FK_76f63d53af55466f65b6e3d03e5"`,
    );
    await queryRunner.query(
      `ALTER TABLE "radiology_result" ADD CONSTRAINT "FK_76f63d53af55466f65b6e3d03e5" FOREIGN KEY ("technician_id") REFERENCES "user"("id") ON DELETE SET NULL ON UPDATE NO ACTION`,
    );
    await queryRunner.query(
      `ALTER TABLE "patient_document_request" DROP CONSTRAINT IF EXISTS "FK_50ad0d147a6eb5811537d7d0547"`,
    );
    await queryRunner.query(
      `ALTER TABLE "patient_document_request" DROP CONSTRAINT IF EXISTS "FK_50ad0d147a6eb5811537d7d0547"`,
    );
    await queryRunner.query(
      `ALTER TABLE "patient_document_request" ADD CONSTRAINT "FK_50ad0d147a6eb5811537d7d0547" FOREIGN KEY ("order_id") REFERENCES "ancillary_order"("id") ON DELETE CASCADE ON UPDATE NO ACTION`,
    );
    await queryRunner.query(
      `ALTER TABLE "pharmacy_order_detail" DROP CONSTRAINT IF EXISTS "FK_26031ee6b9d1a109ac709c862d6"`,
    );
    await queryRunner.query(
      `ALTER TABLE "pharmacy_order_detail" DROP CONSTRAINT IF EXISTS "FK_26031ee6b9d1a109ac709c862d6"`,
    );
    await queryRunner.query(
      `ALTER TABLE "pharmacy_order_detail" ADD CONSTRAINT "FK_26031ee6b9d1a109ac709c862d6" FOREIGN KEY ("order_id") REFERENCES "ancillary_order"("id") ON DELETE CASCADE ON UPDATE NO ACTION`,
    );
    await queryRunner.query(
      `ALTER TABLE "pharmacy_order_detail" DROP CONSTRAINT IF EXISTS "FK_30a2aeb755c35e8b15e91d495a1"`,
    );
    await queryRunner.query(
      `ALTER TABLE "pharmacy_order_detail" DROP CONSTRAINT IF EXISTS "FK_30a2aeb755c35e8b15e91d495a1"`,
    );
    await queryRunner.query(
      `ALTER TABLE "pharmacy_order_detail" ADD CONSTRAINT "FK_30a2aeb755c35e8b15e91d495a1" FOREIGN KEY ("prescription_id") REFERENCES "prescription"("id") ON DELETE SET NULL ON UPDATE NO ACTION`,
    );
    await queryRunner.query(
      `ALTER TABLE "lab_result" DROP CONSTRAINT IF EXISTS "FK_0577e4fc7a15627d4daab1c849d"`,
    );
    await queryRunner.query(
      `ALTER TABLE "lab_result" DROP CONSTRAINT IF EXISTS "FK_0577e4fc7a15627d4daab1c849d"`,
    );
    await queryRunner.query(
      `ALTER TABLE "lab_result" ADD CONSTRAINT "FK_0577e4fc7a15627d4daab1c849d" FOREIGN KEY ("order_id") REFERENCES "ancillary_order"("id") ON DELETE CASCADE ON UPDATE NO ACTION`,
    );
    await queryRunner.query(
      `ALTER TABLE "lab_result" DROP CONSTRAINT IF EXISTS "FK_bbb4958ecc27419131004a5c875"`,
    );
    await queryRunner.query(
      `ALTER TABLE "lab_result" DROP CONSTRAINT IF EXISTS "FK_bbb4958ecc27419131004a5c875"`,
    );
    await queryRunner.query(
      `ALTER TABLE "lab_result" ADD CONSTRAINT "FK_bbb4958ecc27419131004a5c875" FOREIGN KEY ("performed_by_id") REFERENCES "user"("id") ON DELETE SET NULL ON UPDATE NO ACTION`,
    );
    await queryRunner.query(
      `ALTER TABLE "radiology_order_detail" DROP CONSTRAINT IF EXISTS "FK_199bd0bafa546fd39da95854d0d"`,
    );
    await queryRunner.query(
      `ALTER TABLE "radiology_order_detail" DROP CONSTRAINT IF EXISTS "FK_199bd0bafa546fd39da95854d0d"`,
    );
    await queryRunner.query(
      `ALTER TABLE "radiology_order_detail" ADD CONSTRAINT "FK_199bd0bafa546fd39da95854d0d" FOREIGN KEY ("order_id") REFERENCES "ancillary_order"("id") ON DELETE CASCADE ON UPDATE NO ACTION`,
    );
    await queryRunner.query(
      `ALTER TABLE "lab_order_detail" DROP CONSTRAINT IF EXISTS "FK_43ff28f63859b227661fb1c7094"`,
    );
    await queryRunner.query(
      `ALTER TABLE "lab_order_detail" DROP CONSTRAINT IF EXISTS "FK_43ff28f63859b227661fb1c7094"`,
    );
    await queryRunner.query(
      `ALTER TABLE "lab_order_detail" ADD CONSTRAINT "FK_43ff28f63859b227661fb1c7094" FOREIGN KEY ("order_id") REFERENCES "ancillary_order"("id") ON DELETE CASCADE ON UPDATE NO ACTION`,
    );
    // NOTE: lab_result→lab_request FK removed — lab_request table no longer exists (laboratory module deleted)
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `ALTER TABLE "lab_result" DROP CONSTRAINT "FK_08619a427d9cc70a0721e747906"`,
    );
    await queryRunner.query(
      `ALTER TABLE "lab_order_detail" DROP CONSTRAINT "FK_43ff28f63859b227661fb1c7094"`,
    );
    await queryRunner.query(
      `ALTER TABLE "radiology_order_detail" DROP CONSTRAINT "FK_199bd0bafa546fd39da95854d0d"`,
    );
    await queryRunner.query(
      `ALTER TABLE "lab_result" DROP CONSTRAINT "FK_bbb4958ecc27419131004a5c875"`,
    );
    await queryRunner.query(
      `ALTER TABLE "lab_result" DROP CONSTRAINT "FK_0577e4fc7a15627d4daab1c849d"`,
    );
    await queryRunner.query(
      `ALTER TABLE "pharmacy_order_detail" DROP CONSTRAINT "FK_30a2aeb755c35e8b15e91d495a1"`,
    );
    await queryRunner.query(
      `ALTER TABLE "pharmacy_order_detail" DROP CONSTRAINT "FK_26031ee6b9d1a109ac709c862d6"`,
    );
    await queryRunner.query(
      `ALTER TABLE "patient_document_request" DROP CONSTRAINT "FK_50ad0d147a6eb5811537d7d0547"`,
    );
    await queryRunner.query(
      `ALTER TABLE "radiology_result" DROP CONSTRAINT "FK_76f63d53af55466f65b6e3d03e5"`,
    );
    await queryRunner.query(
      `ALTER TABLE "radiology_result" DROP CONSTRAINT "FK_f0d9a3d947a36559373e08900f1"`,
    );
    await queryRunner.query(
      `ALTER TABLE "radiology_result" DROP CONSTRAINT "FK_26a904f34a67486fecd107b6bcd"`,
    );
    await queryRunner.query(
      `ALTER TABLE "ancillary_order" DROP CONSTRAINT "FK_618c48d11910a5c5dffc596265b"`,
    );
    await queryRunner.query(
      `ALTER TABLE "ancillary_order" DROP CONSTRAINT "FK_d97da39d00134ff528a47a6251e"`,
    );
    await queryRunner.query(
      `ALTER TABLE "ancillary_order" DROP CONSTRAINT "FK_4bf8761e17b0fc3604981ef1179"`,
    );
    await queryRunner.query(
      `ALTER TABLE "ancillary_order" DROP CONSTRAINT "FK_b0051aee6dac2a094ee5ca3dc0c"`,
    );
    await queryRunner.query(
      `ALTER TABLE "facility_service" DROP CONSTRAINT "FK_416270bfcbd1054e50765f765b0"`,
    );
    await queryRunner.query(
      `ALTER TABLE "facility_service" DROP CONSTRAINT "FK_f53e18fddfff098dc86d0117fd5"`,
    );
    await queryRunner.query(
      `ALTER TABLE "notification_preference" DROP CONSTRAINT "UQ_1afa279facdf9628e41b3e8b941"`,
    );
    await queryRunner.query(
      `DROP INDEX "public"."IDX_08619a427d9cc70a0721e74790"`,
    );
    await queryRunner.query(
      `DROP INDEX "public"."IDX_0577e4fc7a15627d4daab1c849"`,
    );
    await queryRunner.query(
      `ALTER TABLE "notification_quiet_hours" ALTER COLUMN "endTime" SET DEFAULT '07:00:00'`,
    );
    await queryRunner.query(
      `ALTER TABLE "notification_quiet_hours" ALTER COLUMN "startTime" SET DEFAULT '22:00:00'`,
    );
    await queryRunner.query(
      `CREATE TYPE "public"."notification_preference_category_enum_old" AS ENUM('APPOINTMENT_REMINDER', 'APPOINTMENT_CONFIRMED', 'APPOINTMENT_CANCELLED', 'APPOINTMENT_RESCHEDULED', 'APPOINTMENT_CHECK_IN', 'APPOINTMENT_DOCTOR_READY', 'NEW_MESSAGE', 'NEW_GROUP_MESSAGE', 'VIDEO_CALL_STARTED', 'VIDEO_CALL_REMINDER', 'PRESCRIPTION_READY', 'PRESCRIPTION_UPDATED', 'LAB_RESULTS_READY', 'MEDICAL_RECORD_UPDATED', 'DOCUMENT_SHARED', 'PAYMENT_RECEIVED', 'PAYMENT_DUE', 'INSURANCE_EXPIRING', 'REGISTRATION_COMPLETE', 'PROFILE_UPDATED', 'LEAVE_REQUEST_STATUS', 'NEW_PATIENT_ASSIGNED', 'SCHEDULE_CHANGED', 'CLINIC_ANNOUNCEMENT', 'STOCK_ALERT', 'MAINTENANCE_ALERT', 'SYSTEM_UPDATE', 'SECURITY_ALERT', 'LOGIN_ALERT', 'PASSWORD_CHANGED', 'GENERAL_ALERT', 'QUEUE_TURN_APPROACHING', 'QUEUE_CALLED', 'QUEUE_POSITION_UPDATE', 'QUEUE_TICKET_CANCELLED', 'QUEUE_SESSION_OPENED', 'QUEUE_SESSION_PAUSED', 'QUEUE_SESSION_CLOSED', 'QUEUE_IN_PROGRESS', 'INVOICE_GENERATED', 'INVOICE_FINALIZED', 'PAYMENT_CONFIRMED', 'ADMISSION_CONFIRMED', 'DISCHARGE_READY', 'SUBSCRIPTION_EXPIRY_WARNING', 'SUBSCRIPTION_EXPIRED', 'SUBSCRIPTION_RENEWED', 'COMMUNITY_REQUEST_NEARBY', 'COMMUNITY_REQUEST_RESPONSE', 'CALENDAR_EVENT_REMINDER')`,
    );
    await queryRunner.query(
      `ALTER TABLE "notification_preference" ALTER COLUMN "category" TYPE "public"."notification_preference_category_enum_old" USING "category"::"text"::"public"."notification_preference_category_enum_old"`,
    );
    await queryRunner.query(
      `DROP TYPE "public"."notification_preference_category_enum"`,
    );
    await queryRunner.query(
      `ALTER TYPE "public"."notification_preference_category_enum_old" RENAME TO "notification_preference_category_enum"`,
    );
    await queryRunner.query(
      `ALTER TABLE "notification_preference" DROP CONSTRAINT IF EXISTS "UQ_1afa279facdf9628e41b3e8b941"`,
    );
    await queryRunner.query(
      `ALTER TABLE "notification_preference" DROP CONSTRAINT IF EXISTS "UQ_1afa279facdf9628e41b3e8b941"`,
    );
    await queryRunner.query(
      `ALTER TABLE "notification_preference" ADD CONSTRAINT "UQ_1afa279facdf9628e41b3e8b941" UNIQUE ("userId", "category")`,
    );
    await queryRunner.query(
      `CREATE TYPE "public"."notification_category_enum_old" AS ENUM('APPOINTMENT_REMINDER', 'APPOINTMENT_CONFIRMED', 'APPOINTMENT_CANCELLED', 'APPOINTMENT_RESCHEDULED', 'APPOINTMENT_CHECK_IN', 'APPOINTMENT_DOCTOR_READY', 'NEW_MESSAGE', 'NEW_GROUP_MESSAGE', 'VIDEO_CALL_STARTED', 'VIDEO_CALL_REMINDER', 'PRESCRIPTION_READY', 'PRESCRIPTION_UPDATED', 'LAB_RESULTS_READY', 'MEDICAL_RECORD_UPDATED', 'DOCUMENT_SHARED', 'PAYMENT_RECEIVED', 'PAYMENT_DUE', 'INSURANCE_EXPIRING', 'REGISTRATION_COMPLETE', 'PROFILE_UPDATED', 'LEAVE_REQUEST_STATUS', 'NEW_PATIENT_ASSIGNED', 'SCHEDULE_CHANGED', 'CLINIC_ANNOUNCEMENT', 'STOCK_ALERT', 'MAINTENANCE_ALERT', 'SYSTEM_UPDATE', 'SECURITY_ALERT', 'LOGIN_ALERT', 'PASSWORD_CHANGED', 'GENERAL_ALERT', 'QUEUE_TURN_APPROACHING', 'QUEUE_CALLED', 'QUEUE_POSITION_UPDATE', 'QUEUE_TICKET_CANCELLED', 'QUEUE_SESSION_OPENED', 'QUEUE_SESSION_PAUSED', 'QUEUE_SESSION_CLOSED', 'QUEUE_IN_PROGRESS', 'INVOICE_GENERATED', 'INVOICE_FINALIZED', 'PAYMENT_CONFIRMED', 'ADMISSION_CONFIRMED', 'DISCHARGE_READY', 'SUBSCRIPTION_EXPIRY_WARNING', 'SUBSCRIPTION_EXPIRED', 'SUBSCRIPTION_RENEWED', 'COMMUNITY_REQUEST_NEARBY', 'COMMUNITY_REQUEST_RESPONSE', 'CALENDAR_EVENT_REMINDER')`,
    );
    await queryRunner.query(
      `ALTER TABLE "notification" ALTER COLUMN "category" DROP DEFAULT`,
    );
    await queryRunner.query(
      `ALTER TABLE "notification" ALTER COLUMN "category" TYPE "public"."notification_category_enum_old" USING "category"::"text"::"public"."notification_category_enum_old"`,
    );
    await queryRunner.query(
      `ALTER TABLE "notification" ALTER COLUMN "category" SET DEFAULT 'GENERAL_ALERT'`,
    );
    await queryRunner.query(`DROP TYPE "public"."notification_category_enum"`);
    await queryRunner.query(
      `ALTER TYPE "public"."notification_category_enum_old" RENAME TO "notification_category_enum"`,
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
    await queryRunner.query(`ALTER TABLE "lab_result" DROP COLUMN "updatedAt"`);
    await queryRunner.query(`ALTER TABLE "lab_result" DROP COLUMN "createdAt"`);
    await queryRunner.query(
      `ALTER TABLE "lab_result" DROP COLUMN "hasCriticalValues"`,
    );
    await queryRunner.query(`ALTER TABLE "lab_result" DROP COLUMN "pdfUrl"`);
    await queryRunner.query(
      `ALTER TABLE "lab_result" DROP COLUMN "lab_request_id"`,
    );
    await queryRunner.query(
      `ALTER TABLE "lab_result" DROP COLUMN "updated_at"`,
    );
    await queryRunner.query(
      `ALTER TABLE "lab_result" DROP COLUMN "created_at"`,
    );
    await queryRunner.query(
      `ALTER TABLE "lab_result" DROP COLUMN "has_critical_values"`,
    );
    await queryRunner.query(`ALTER TABLE "lab_result" DROP COLUMN "pdf_url"`);
    await queryRunner.query(
      `ALTER TABLE "lab_result" DROP CONSTRAINT "UQ_0577e4fc7a15627d4daab1c849d"`,
    );
    await queryRunner.query(`ALTER TABLE "lab_result" DROP COLUMN "order_id"`);
    await queryRunner.query(`ALTER TABLE "lab_result" ADD "pdfUrl" text`);
    await queryRunner.query(
      `ALTER TABLE "lab_result" ADD "updatedAt" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now()`,
    );
    await queryRunner.query(
      `ALTER TABLE "lab_result" ADD "createdAt" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now()`,
    );
    await queryRunner.query(
      `ALTER TABLE "lab_result" ADD "hasCriticalValues" boolean NOT NULL DEFAULT false`,
    );
    await queryRunner.query(
      `ALTER TABLE "lab_result" ADD "lab_request_id" uuid NOT NULL`,
    );
    await queryRunner.query(
      `DROP INDEX "public"."IDX_43ff28f63859b227661fb1c709"`,
    );
    await queryRunner.query(`DROP TABLE "lab_order_detail"`);
    await queryRunner.query(
      `DROP INDEX "public"."IDX_199bd0bafa546fd39da95854d0"`,
    );
    await queryRunner.query(`DROP TABLE "radiology_order_detail"`);
    await queryRunner.query(
      `DROP TYPE "public"."radiology_order_detail_modality_enum"`,
    );
    await queryRunner.query(
      `DROP INDEX "public"."IDX_26031ee6b9d1a109ac709c862d"`,
    );
    await queryRunner.query(`DROP TABLE "pharmacy_order_detail"`);
    await queryRunner.query(
      `DROP INDEX "public"."IDX_50ad0d147a6eb5811537d7d054"`,
    );
    await queryRunner.query(`DROP TABLE "patient_document_request"`);
    await queryRunner.query(
      `DROP INDEX "public"."IDX_26a904f34a67486fecd107b6bc"`,
    );
    await queryRunner.query(`DROP TABLE "radiology_result"`);
    await queryRunner.query(
      `DROP TYPE "public"."radiology_result_report_status_enum"`,
    );
    await queryRunner.query(
      `DROP INDEX "public"."IDX_2fe82b54fdacac7f8566094b02"`,
    );
    await queryRunner.query(
      `DROP INDEX "public"."IDX_618c48d11910a5c5dffc596265"`,
    );
    await queryRunner.query(
      `DROP INDEX "public"."IDX_b0051aee6dac2a094ee5ca3dc0"`,
    );
    await queryRunner.query(
      `DROP INDEX "public"."IDX_0ccfc1900e46ad1c9212dc358f"`,
    );
    await queryRunner.query(`DROP TABLE "ancillary_order"`);
    await queryRunner.query(
      `DROP TYPE "public"."ancillary_order_destination_mode_enum"`,
    );
    await queryRunner.query(
      `DROP TYPE "public"."ancillary_order_priority_enum"`,
    );
    await queryRunner.query(`DROP TYPE "public"."ancillary_order_status_enum"`);
    await queryRunner.query(`DROP TYPE "public"."ancillary_order_type_enum"`);
    await queryRunner.query(
      `DROP INDEX "public"."IDX_416270bfcbd1054e50765f765b"`,
    );
    await queryRunner.query(
      `DROP INDEX "public"."IDX_f53e18fddfff098dc86d0117fd"`,
    );
    await queryRunner.query(`DROP TABLE "facility_service"`);
    await queryRunner.query(`DROP TYPE "public"."facility_service_type_enum"`);
    await queryRunner.query(
      `CREATE INDEX IF NOT EXISTS "IDX_08619a427d9cc70a0721e74790" ON "lab_result" ("lab_request_id") `,
    );
    await queryRunner.query(
      `ALTER TABLE "lab_result" DROP CONSTRAINT IF EXISTS "FK_08619a427d9cc70a0721e747906"`,
    );
    await queryRunner.query(
      `ALTER TABLE "lab_result" DROP CONSTRAINT IF EXISTS "FK_08619a427d9cc70a0721e747906"`,
    );
    await queryRunner.query(
      `ALTER TABLE "lab_result" ADD CONSTRAINT "FK_08619a427d9cc70a0721e747906" FOREIGN KEY ("lab_request_id") REFERENCES "lab_request"("id") ON DELETE CASCADE ON UPDATE NO ACTION`,
    );
  }
}
