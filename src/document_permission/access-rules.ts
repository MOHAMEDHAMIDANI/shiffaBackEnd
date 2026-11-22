import { EntityManager } from 'typeorm';
import { security_level } from 'src/common/enum/all.enum';

/**
 * Shared document-access rules. Used by BOTH the download/view guard
 * (AccessControlService) and the EHR timeline lock state
 * (PatientService.getPatientHistory) so that "LOCKED" in the UI ⇔ 403 on open.
 *
 * Without an explicit grant (permission / emergency access):
 *   - PUBLIC                        → anyone authenticated
 *   - owner / uploader              → always
 *   - staff of the document's branch → PUBLIC, PRIVATE, CONFIDENTIAL (not RESTRICTED)
 *   - care relation (treating doctor
 *     or a visit with the patient)  → PUBLIC, PRIVATE only (documents without a branch)
 */
export const STAFF_VISIBLE_LEVELS: string[] = [
  security_level.PUBLIC,
  security_level.PRIVATE,
  security_level.CONFIDENTIAL,
];

export const RELATION_VISIBLE_LEVELS: string[] = [security_level.PUBLIC, security_level.PRIVATE];

export function levelOf(doc: { securityLevel?: string | null }): string {
  return doc.securityLevel || security_level.PRIVATE;
}

/**
 * True if `userId` (a doctor's user id) has a care relation with the patient:
 * an active patient_doctor link or at least one visit.
 */
export async function hasCareRelation(
  manager: EntityManager,
  userId: string,
  patient: { patientId?: string | null; patientUserId?: string | null },
): Promise<boolean> {
  if (!userId || (!patient.patientId && !patient.patientUserId)) return false;
  const rows = await manager.query(
    `SELECT 1 FROM patient p
     WHERE (p.id = $2 OR p.user_id = $3)
       AND (
         EXISTS (
           SELECT 1 FROM patient_doctor pd JOIN doctor d ON d.id = pd.doctor_id
           WHERE pd.patient_id = p.id AND pd."isActive" = true AND d.user_id = $1
         )
         OR EXISTS (
           SELECT 1 FROM visit v JOIN doctor d ON d.id = v.doctor_id
           WHERE v.patient_id = p.id AND d.user_id = $1
         )
       )
     LIMIT 1`,
    [userId, patient.patientId ?? null, patient.patientUserId ?? null],
  );
  return rows?.length > 0;
}
