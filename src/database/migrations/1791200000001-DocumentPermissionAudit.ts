import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * document_permission: record who revoked a grant (instead of overwriting the
 * grantor) and distinguish expiry from revocation. Existing rows that the old
 * expiry job marked as "revoked" with reason 'Expired' are converted.
 */
export class DocumentPermissionAudit1791200000001 implements MigrationInterface {
  name = 'DocumentPermissionAudit1791200000001';

  public async up(q: QueryRunner): Promise<void> {
    await q.query(`ALTER TABLE "document_permission" ADD COLUMN IF NOT EXISTS "revokedById" uuid`);
    await q.query(`ALTER TABLE "document_permission" ADD COLUMN IF NOT EXISTS "expiredAt" timestamptz`);
    await q.query(
      `UPDATE "document_permission"
       SET "expiredAt" = "revokedAt", "revokedAt" = NULL, "revokeReason" = 'EXPIRED'
       WHERE "revokeReason" = 'Expired' AND "revokedAt" IS NOT NULL`,
    );
  }

  public async down(q: QueryRunner): Promise<void> {
    await q.query(
      `UPDATE "document_permission" SET "revokedAt" = "expiredAt", "revokeReason" = 'Expired'
       WHERE "revokeReason" = 'EXPIRED' AND "expiredAt" IS NOT NULL`,
    );
    await q.query(`ALTER TABLE "document_permission" DROP COLUMN IF EXISTS "expiredAt"`);
    await q.query(`ALTER TABLE "document_permission" DROP COLUMN IF EXISTS "revokedById"`);
  }
}
