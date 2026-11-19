import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * RIS v2 phase 3: department booking, check-in and room queues.
 *  - radiology_exam: exam catalog (duration, preparation, price, online booking)
 *  - radiology_exam_schedule: department opening hours + parallel capacity per modality
 *  - queue_session.owner_type: 'DOCTOR' (all existing rows) or 'DEPARTMENT' (one
 *    queue per center and day, owned by the center; technicians call by exam type)
 *  - queue_ticket.ancillary_order_id / ancillary_order.queue_ticket_id: ticket <-> exam
 * Doctor sessions are untouched.
 */
export class RadiologyDepartmentFlow1791100000006 implements MigrationInterface {
  name = 'RadiologyDepartmentFlow1791100000006';

  public async up(q: QueryRunner): Promise<void> {

    await q.query(`
      CREATE TABLE IF NOT EXISTS "radiology_exam" (
        "id" uuid NOT NULL DEFAULT uuid_generate_v4(),
        "clinic_id" uuid NOT NULL,
        "code" varchar(30),
        "name" varchar(200) NOT NULL,
        "modality" varchar(30) NOT NULL,
        "body_region" varchar(150),
        "contrast" boolean NOT NULL DEFAULT false,
        "duration_min" int NOT NULL DEFAULT 15,
        "preparation_text" text,
        "price" numeric(12,2),
        "price_list_item_id" uuid,
        "online_bookable" boolean NOT NULL DEFAULT true,
        "is_active" boolean NOT NULL DEFAULT true,
        "created_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
        "updated_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
        CONSTRAINT "PK_radiology_exam" PRIMARY KEY ("id"),
        CONSTRAINT "FK_radiology_exam_clinic" FOREIGN KEY ("clinic_id") REFERENCES "clinic"("id") ON DELETE CASCADE
      )`);
    await q.query(`CREATE INDEX IF NOT EXISTS "IDX_radiology_exam_clinic" ON "radiology_exam" ("clinic_id", "is_active")`);

    await q.query(`
      CREATE TABLE IF NOT EXISTS "radiology_exam_schedule" (
        "id" uuid NOT NULL DEFAULT uuid_generate_v4(),
        "clinic_id" uuid NOT NULL,
        "modality" varchar(30) NOT NULL,
        "day_of_week" smallint NOT NULL,
        "open_time" varchar(5) NOT NULL,
        "close_time" varchar(5) NOT NULL,
        "parallel_capacity" int NOT NULL DEFAULT 1,
        "created_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
        CONSTRAINT "PK_radiology_exam_schedule" PRIMARY KEY ("id"),
        CONSTRAINT "FK_radiology_exam_schedule_clinic" FOREIGN KEY ("clinic_id") REFERENCES "clinic"("id") ON DELETE CASCADE,
        CONSTRAINT "CHK_radiology_schedule_dow" CHECK ("day_of_week" BETWEEN 0 AND 6),
        CONSTRAINT "CHK_radiology_schedule_capacity" CHECK ("parallel_capacity" > 0)
      )`);
    await q.query(`CREATE INDEX IF NOT EXISTS "IDX_radiology_schedule_clinic" ON "radiology_exam_schedule" ("clinic_id", "modality", "day_of_week")`);

    // Center-owned queue: one per center and day. Existing sessions are doctor sessions.
    await q.query(`ALTER TABLE "queue_session" ADD COLUMN IF NOT EXISTS "owner_type" varchar(20) NOT NULL DEFAULT 'DOCTOR'`);
    await q.query(
      `CREATE UNIQUE INDEX IF NOT EXISTS "UQ_queue_session_department_day" ON "queue_session" ("clinic_id", "date") WHERE "owner_type" = 'DEPARTMENT'`,
    );

    await q.query(`ALTER TABLE "queue_ticket" ADD COLUMN IF NOT EXISTS "ancillary_order_id" uuid`);
    await q.query(`CREATE INDEX IF NOT EXISTS "IDX_queue_ticket_order" ON "queue_ticket" ("ancillary_order_id") WHERE "ancillary_order_id" IS NOT NULL`);

    await q.query(`
      ALTER TABLE "ancillary_order"
        ADD COLUMN IF NOT EXISTS "exam_id" uuid,
        ADD COLUMN IF NOT EXISTS "online_booked" boolean NOT NULL DEFAULT false,
        ADD COLUMN IF NOT EXISTS "queue_ticket_id" uuid,
        ADD COLUMN IF NOT EXISTS "checked_in_at" TIMESTAMP WITH TIME ZONE`);
  }

  public async down(q: QueryRunner): Promise<void> {
    await q.query(`
      ALTER TABLE "ancillary_order"
        DROP COLUMN IF EXISTS "checked_in_at",
        DROP COLUMN IF EXISTS "queue_ticket_id",
        DROP COLUMN IF EXISTS "online_booked",
        DROP COLUMN IF EXISTS "exam_id"`);
    await q.query(`DROP INDEX IF EXISTS "IDX_queue_ticket_order"`);
    await q.query(`ALTER TABLE "queue_ticket" DROP COLUMN IF EXISTS "ancillary_order_id"`);
    await q.query(`DROP INDEX IF EXISTS "UQ_queue_session_department_day"`);
    await q.query(`ALTER TABLE "queue_session" DROP COLUMN IF EXISTS "owner_type"`);
    await q.query(`DROP TABLE IF EXISTS "radiology_exam_schedule"`);
    await q.query(`DROP TABLE IF EXISTS "radiology_exam"`);
  }
}
