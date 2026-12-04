import { DataSource } from 'typeorm';
import { role_type } from '../enum/all.enum';

export const OWNER_ROLE_VALUES: ReadonlySet<string> = new Set([
  role_type.CLINIC_OWNER,
  role_type.PHARMACY_OWNER,
  role_type.LAB_OWNER,
  role_type.RADIOLOGY_OWNER,
  role_type.HOSPITAL_OWNER,
]);

export function isOwnerRole(role?: string | null): boolean {
  return !!role && OWNER_ROLE_VALUES.has(role);
}

/** Owner role that goes with a facility type (hospital owners use the clinic portal). */
export function ownerRoleForFacilityType(facilityType?: string | null): role_type {
  switch (facilityType) {
    case 'PHARMACY':
      return role_type.PHARMACY_OWNER;
    case 'LABORATORY':
      return role_type.LAB_OWNER;
    case 'RADIOLOGY':
      return role_type.RADIOLOGY_OWNER;
    case 'HOSPITAL':
      return role_type.HOSPITAL_OWNER;
    default:
      return role_type.CLINIC_OWNER;
  }
}

/**
 * Owner roles a user really holds, read from the ownership tables — not from
 * user.role. An account approved as owner while it was already a patient (or a
 * doctor) keeps its old user.role, so guards must look here.
 * A hospital owner also counts as CLINIC_OWNER (same portal, same routes).
 */
export async function findOwnerRoles(
  dataSource: DataSource,
  userId: string,
  clinicId?: string | null,
): Promise<Set<string>> {
  const params: any[] = [userId];
  let clinicFilter = '';
  if (clinicId) {
    params.push(clinicId);
    clinicFilter = 'AND c.id = $2';
  }
  const rows: Array<{ facility_type: string | null }> = await dataSource.query(
    `SELECT c.facility_type FROM facility_ownership fo
       JOIN clinic c ON c.id = fo.clinic_id
      WHERE fo.user_id = $1 AND fo.is_active = true ${clinicFilter}
     UNION
     SELECT c.facility_type FROM clinic_owner co
       JOIN clinic c ON c.owner_id = co.id
      WHERE co.user_id = $1 ${clinicFilter}`,
    params,
  );
  const roles = new Set<string>();
  for (const r of rows) {
    const role = ownerRoleForFacilityType(r.facility_type);
    roles.add(role);
    if (role === role_type.HOSPITAL_OWNER) roles.add(role_type.CLINIC_OWNER);
  }
  return roles;
}

/**
 * Owner of a clinic / hospital who is also one of its doctors (active branch link): his owner
 * session acts as that doctor too ("owner & doctor", one portal). Returns the doctor id, or null.
 */
export async function findActingDoctorId(
  dataSource: DataSource,
  userId: string,
  facilityId: string | null | undefined,
): Promise<string | null> {
  if (!facilityId) return null;
  const [row] = await dataSource.query(
    `SELECT d.id FROM doctor d
       JOIN doctor_branch_associations dba ON dba.doctor_id = d.id AND dba."isActive" = true
       JOIN clinic_branch cb ON cb.id = dba.branch_id
       JOIN clinic c ON c.id = cb.clinic_id
      WHERE d.user_id = $1 AND c.id = $2 AND COALESCE(c.facility_type::text, 'CLINIC') IN ('CLINIC', 'HOSPITAL')
      LIMIT 1`,
    [userId, facilityId],
  );
  return row?.id ?? null;
}
