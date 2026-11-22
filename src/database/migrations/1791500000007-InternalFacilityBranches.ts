import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Internal facilities (lab / pharmacy / radiology inside a clinic or hospital)
 * were created with position 0,0 and no phone. They sit in their parent's
 * building: copy the position, place and phones of the parent branch they are
 * in (or the parent's main branch).
 */
export class InternalFacilityBranches1791500000007 implements MigrationInterface {
  name = 'InternalFacilityBranches1791500000007';

  public async up(q: QueryRunner): Promise<void> {
    await q.query(`
      UPDATE clinic_branch cb
         SET latitude = host.latitude,
             longitude = host.longitude,
             wilaya = COALESCE(cb.wilaya, host.wilaya),
             commune = COALESCE(cb.commune, host.commune),
             "phoneNumber" = COALESCE(NULLIF(cb."phoneNumber", ''), host."phoneNumber"),
             phones = COALESCE(cb.phones, host.phones)
        FROM clinic child
        JOIN LATERAL (
          SELECT b.* FROM clinic_branch b
           WHERE (child.parent_branch_id IS NOT NULL AND b.id = child.parent_branch_id)
              OR (child.parent_branch_id IS NULL AND b.clinic_id = child.parent_clinic_id)
           ORDER BY (b.id = child.parent_branch_id) DESC NULLS LAST, b."isMainBranch" DESC NULLS LAST
           LIMIT 1
        ) host ON true
       WHERE cb.clinic_id = child.id
         AND child.parent_clinic_id IS NOT NULL
         AND COALESCE(cb.latitude, 0) = 0 AND COALESCE(cb.longitude, 0) = 0`);
  }

  public async down(): Promise<void> {
    // data fix only
  }
}
