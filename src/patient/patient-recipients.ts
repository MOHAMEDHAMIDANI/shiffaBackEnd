import { DataSource, EntityManager } from 'typeorm';

/**
 * Who is told about something that concerns a patient:
 *  - the patient's own account (when they have one);
 *  - guardians (family_link GUARDIAN, ACTIVE) — a child or an elderly parent
 *    without an account is followed by them;
 *  - delegates who asked for a copy (DELEGATE, ACTIVE, notify_copy).
 * Duplicates removed. Safe before the family migration ran (falls back to
 * the patient's own account).
 */
export async function patientNotificationRecipients(
  db: DataSource | EntityManager,
  patientId: string | null | undefined,
): Promise<string[]> {
  if (!patientId) return [];
  const ids = new Set<string>();
  const [own] = await db.query(`SELECT user_id FROM patient WHERE id = $1`, [patientId]).catch(() => []);
  if (own?.user_id) ids.add(own.user_id);
  const family: Array<{ grantee_user_id: string }> = await db
    .query(
      `SELECT grantee_user_id FROM family_link
        WHERE patient_id = $1 AND status = 'ACTIVE' AND grantee_user_id IS NOT NULL
          AND (kind = 'GUARDIAN' OR notify_copy = true)`,
      [patientId],
    )
    .catch(() => []);
  family.forEach((f) => ids.add(f.grantee_user_id));
  return [...ids];
}
