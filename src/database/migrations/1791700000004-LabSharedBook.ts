import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Labs work as one facility: their branches use the shared appointment book and the shared
 * queue (opens with the branch hours, online tickets, TV display) — patients can book or take
 * a ticket at a lab like at a clinic. Only non-encrypted columns are touched.
 */
export class LabSharedBook1791700000004 implements MigrationInterface {
  name = 'LabSharedBook1791700000004';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      UPDATE clinic_branch b
         SET scheduling_mode = 'SHARED',
             "branchQueueSettings" = (COALESCE(b."branchQueueSettings"::jsonb, '{}'::jsonb) || '{"useSharedQueue": true}'::jsonb)::json
        FROM clinic c
       WHERE c.id = b.clinic_id AND c.facility_type = 'LABORATORY' AND b.scheduling_mode <> 'SHARED'
    `);
  }

  public async down(): Promise<void> {
    // Kept: switching back is a per-branch owner choice.
  }
}
