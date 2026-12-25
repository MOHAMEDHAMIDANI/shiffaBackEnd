import { DataSource, EntityManager } from 'typeorm';
import { getEffectiveStaffPermissions } from 'src/common/permissions/staff-permission-catalog';
import { ancillary_order_type, staff_permission } from 'src/common/enum/all.enum';

const HANDLES: Partial<Record<ancillary_order_type, staff_permission[]>> = {
  [ancillary_order_type.RADIOLOGY]: [
    staff_permission.MANAGE_IMAGING_ORDERS,
    staff_permission.PERFORM_IMAGING,
    staff_permission.UPLOAD_IMAGING_RESULTS,
  ],
  [ancillary_order_type.LAB]: [staff_permission.MANAGE_LAB_ORDERS, staff_permission.UPDATE_LAB_RESULTS],
};

/** node-postgres returns enum[] columns as '{A,B}' strings. */
function pgArray(v: string | string[] | null | undefined): string[] | null {
  if (v === null || v === undefined) return null;
  if (Array.isArray(v)) return v;
  const inner = v.replace(/^\{|\}$/g, '').trim();
  return inner ? inner.split(',').map((x) => x.replace(/"/g, '').trim()) : [];
}

/**
 * Accounts told about a lab / imaging request at the facility that performs it: active staff
 * whose permissions let them handle it, of the given branch when it belongs to that facility.
 * Nobody (a solo center): its owners, or the owners of the clinic it is a department of.
 */
export async function facilityRequestRecipients(
  db: DataSource | EntityManager,
  facilityId: string | null | undefined,
  type: ancillary_order_type,
  branchId?: string | null,
): Promise<string[]> {
  const needed = HANDLES[type];
  if (!facilityId || !needed) return [];
  const staff: any[] = await db.query(
    `SELECT cs.user_id, cs.role, cs.permissions, cr.permissions AS role_permissions
       FROM clinic_staff cs
       LEFT JOIN clinic_role cr ON cr.id = cs.custom_role_id
      WHERE cs.clinic_id = $1 AND cs.status = 'ACTIVE'
        AND (cs.branch_id IS NULL
             OR NOT EXISTS (SELECT 1 FROM clinic_branch b WHERE b.id = $2::uuid AND b.clinic_id = $1)
             OR cs.branch_id = $2::uuid
             OR EXISTS (SELECT 1 FROM staff_branch_associations sba WHERE sba.staff_id = cs.id AND sba.branch_id = $2::uuid))`,
    [facilityId, branchId ?? null],
  );
  const ids = staff
    .filter((s) => {
      const perms = getEffectiveStaffPermissions({
        role: s.role,
        permissions: pgArray(s.permissions) as staff_permission[] | null,
        customRole: { permissions: (pgArray(s.role_permissions) ?? []) as staff_permission[] },
      });
      return needed.some((p) => perms.includes(p));
    })
    .map((s) => s.user_id as string);
  if (ids.length) return [...new Set(ids)];

  const owners: any[] = await db.query(
    `SELECT DISTINCT fo.user_id FROM clinic c
       JOIN facility_ownership fo ON fo.is_active = true AND fo.clinic_id IN (c.id, c.parent_clinic_id)
      WHERE c.id = $1`,
    [facilityId],
  );
  return owners.map((o) => o.user_id);
}
