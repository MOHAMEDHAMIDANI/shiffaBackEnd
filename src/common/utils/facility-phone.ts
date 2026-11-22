import { DataSource } from 'typeorm';

/**
 * Main phone number of a facility (clinic id or branch id): its main branch's
 * main number, else its parent's (an internal lab / pharmacy has none of its
 * own). Used where a document needs a phone and no branch is known.
 */
export async function facilityMainPhone(dataSource: DataSource, facilityId?: string | null): Promise<string> {
  if (!dataSource || !facilityId) return '';
  const [row] = await dataSource.query(
    `WITH f AS (
       SELECT COALESCE((SELECT clinic_id FROM clinic_branch WHERE id = $1), $1::uuid) AS id
     )
     SELECT COALESCE(
       (SELECT b."phoneNumber" FROM clinic_branch b, f WHERE b.clinic_id = f.id AND b."phoneNumber" <> ''
         ORDER BY b."isMainBranch" DESC NULLS LAST LIMIT 1),
       (SELECT b."phoneNumber" FROM clinic_branch b JOIN clinic c ON c.parent_clinic_id = b.clinic_id, f
         WHERE c.id = f.id AND b."phoneNumber" <> '' ORDER BY b."isMainBranch" DESC NULLS LAST LIMIT 1)
     ) AS phone`,
    [facilityId],
  );
  return row?.phone ?? '';
}
