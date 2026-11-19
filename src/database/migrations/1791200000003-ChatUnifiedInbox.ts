import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Unified professional inbox + chat hygiene.
 *
 * 1. Doctors added through join requests were stored with their DOCTOR id as
 *    participantId (everyone else uses USER ids) → re-key them to user ids.
 * 2. One participant row per (conversation, user). A doctor who is also the
 *    clinic owner used to be in the same group twice (DOCTOR + CLINIC_MANAGER),
 *    which duplicated the conversation in a merged inbox.
 * 3. Merge duplicate staff groups (same clinic / same branch) and drop the
 *    empty branch group of single-branch clinics (it mirrored the clinic group).
 * 4. Guard against new duplicates with partial unique indexes.
 * 5. Chat attachments are uploaded before their message exists and are stored
 *    encrypted → message_id nullable + encryptionMetadata column.
 */
export class ChatUnifiedInbox1791200000003 implements MigrationInterface {
  name = 'ChatUnifiedInbox1791200000003';

  public async up(q: QueryRunner): Promise<void> {
    // ── 1. doctor.id → doctor.user_id ────────────────────────────────────
    await q.query(`
      DELETE FROM conversation_participant cp
      USING doctor d
      WHERE cp."participantId" = d.id
        AND EXISTS (
          SELECT 1 FROM conversation_participant x
          WHERE x.conversation_id = cp.conversation_id AND x."participantId" = d.user_id
        )`);
    await q.query(`
      UPDATE conversation_participant cp SET "participantId" = d.user_id
      FROM doctor d WHERE cp."participantId" = d.id`);

    // ── 2. one row per (conversation, user) ──────────────────────────────
    await q.query(`
      WITH ranked AS (
        SELECT id, conversation_id, "participantId",
          ROW_NUMBER() OVER (
            PARTITION BY conversation_id, "participantId"
            ORDER BY "isActive" DESC,
              CASE "participantType"
                WHEN 'DOCTOR' THEN 1 WHEN 'CLINIC_MANAGER' THEN 2 WHEN 'BRANCH_MANAGER' THEN 3
                WHEN 'ADMIN' THEN 4 WHEN 'NURSE' THEN 5 ELSE 6 END,
              "joinedAt" ASC
          ) AS rn,
          SUM("unreadCount") OVER (PARTITION BY conversation_id, "participantId") AS total_unread,
          BOOL_OR("isPinned") OVER (PARTITION BY conversation_id, "participantId") AS any_pinned
        FROM conversation_participant
      )
      UPDATE conversation_participant cp
      SET "unreadCount" = r.total_unread, "isPinned" = r.any_pinned
      FROM ranked r WHERE cp.id = r.id AND r.rn = 1`);
    await q.query(`
      DELETE FROM conversation_participant cp
      USING (
        SELECT id, ROW_NUMBER() OVER (
          PARTITION BY conversation_id, "participantId"
          ORDER BY "isActive" DESC,
            CASE "participantType"
              WHEN 'DOCTOR' THEN 1 WHEN 'CLINIC_MANAGER' THEN 2 WHEN 'BRANCH_MANAGER' THEN 3
              WHEN 'ADMIN' THEN 4 WHEN 'NURSE' THEN 5 ELSE 6 END,
            "joinedAt" ASC
        ) AS rn
        FROM conversation_participant
      ) d
      WHERE cp.id = d.id AND d.rn > 1`);

    // Replace the (conversation, participant, type) unique index by (conversation, participant).
    const uniques: { indexname: string }[] = await q.query(`
      SELECT indexname FROM pg_indexes
      WHERE tablename = 'conversation_participant'
        AND indexdef ILIKE '%UNIQUE%' AND indexdef ILIKE '%participantType%'`);
    for (const { indexname } of uniques) {
      await q.query(`DROP INDEX IF EXISTS "${indexname}"`);
    }
    await q.query(`CREATE UNIQUE INDEX IF NOT EXISTS "UQ_conversation_participant_user"
      ON conversation_participant (conversation_id, "participantId")`);

    // ── 3. merge duplicate staff groups ──────────────────────────────────
    const fks: { table_name: string; column_name: string }[] = await q.query(`
      SELECT cl.relname AS table_name, att.attname AS column_name
      FROM pg_constraint con
      JOIN pg_class cl ON cl.oid = con.conrelid
      JOIN pg_attribute att ON att.attrelid = con.conrelid AND att.attnum = ANY (con.conkey)
      WHERE con.contype = 'f' AND con.confrelid = 'conversation'::regclass
        AND array_length(con.conkey, 1) = 1`);

    const dupes: { keep: string; drop: string }[] = await q.query(`
      SELECT keep_id AS keep, id AS drop FROM (
        SELECT id,
          FIRST_VALUE(id) OVER (
            PARTITION BY type, COALESCE(branch_id, clinic_id)
            ORDER BY "createdAt" ASC
          ) AS keep_id
        FROM conversation
        WHERE "isGroup" = true AND type IN ('CLINIC_STAFF', 'BRANCH_STAFF')
          AND COALESCE(branch_id, clinic_id) IS NOT NULL
      ) t WHERE id <> keep_id`);
    for (const { keep, drop } of dupes) {
      // participants not already in the kept group move over; the rest go away
      await q.query(`
        UPDATE conversation_participant p SET conversation_id = $1
        WHERE p.conversation_id = $2 AND NOT EXISTS (
          SELECT 1 FROM conversation_participant x WHERE x.conversation_id = $1 AND x."participantId" = p."participantId")`,
        [keep, drop]);
      await q.query(`DELETE FROM conversation_participant WHERE conversation_id = $1`, [drop]);
      for (const fk of fks) {
        if (fk.table_name === 'conversation_participant') continue;
        await q.query(`UPDATE "${fk.table_name}" SET "${fk.column_name}" = $1 WHERE "${fk.column_name}" = $2`, [keep, drop]);
      }
      await q.query(`DELETE FROM conversation WHERE id = $1`, [drop]);
    }

    // Single-branch clinics: the branch group duplicates the clinic group.
    const redundant: { id: string }[] = await q.query(`
      SELECT c.id FROM conversation c
      JOIN clinic_branch b ON b.id = c.branch_id
      WHERE c.type = 'BRANCH_STAFF' AND c."isGroup" = true
        AND (SELECT COUNT(*) FROM clinic_branch b2 WHERE b2.clinic_id = b.clinic_id) = 1
        AND NOT EXISTS (SELECT 1 FROM message m WHERE m.conversation_id = c.id)`);
    for (const { id } of redundant) {
      for (const fk of fks) {
        await q.query(`DELETE FROM "${fk.table_name}" WHERE "${fk.column_name}" = $1`, [id]);
      }
      await q.query(`DELETE FROM conversation WHERE id = $1`, [id]);
    }

    // ── 4. no more duplicate groups ──────────────────────────────────────
    await q.query(`CREATE UNIQUE INDEX IF NOT EXISTS "UQ_conversation_clinic_group"
      ON conversation (clinic_id) WHERE type = 'CLINIC_STAFF' AND "isGroup" = true AND clinic_id IS NOT NULL`);
    await q.query(`CREATE UNIQUE INDEX IF NOT EXISTS "UQ_conversation_branch_group"
      ON conversation (branch_id) WHERE type = 'BRANCH_STAFF' AND "isGroup" = true AND branch_id IS NOT NULL`);

    // ── 5. attachments ───────────────────────────────────────────────────
    await q.query(`ALTER TABLE "file_attachment" ALTER COLUMN "message_id" DROP NOT NULL`);
    await q.query(`ALTER TABLE "file_attachment" ADD COLUMN IF NOT EXISTS "encryptionMetadata" jsonb`);
  }

  public async down(q: QueryRunner): Promise<void> {
    await q.query(`ALTER TABLE "file_attachment" DROP COLUMN IF EXISTS "encryptionMetadata"`);
    await q.query(`DROP INDEX IF EXISTS "UQ_conversation_branch_group"`);
    await q.query(`DROP INDEX IF EXISTS "UQ_conversation_clinic_group"`);
    await q.query(`DROP INDEX IF EXISTS "UQ_conversation_participant_user"`);
    await q.query(`CREATE UNIQUE INDEX IF NOT EXISTS "UQ_conversation_participant_user_type"
      ON conversation_participant (conversation_id, "participantId", "participantType")`);
    // Merged groups / re-keyed participants are not restored.
  }
}
