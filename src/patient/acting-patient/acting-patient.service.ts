import { ForbiddenException, Injectable } from '@nestjs/common';
import { DataSource } from 'typeorm';
import { ActingLevel, ActingPatientContext } from './acting-patient.decorator';

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const RANK: Record<string, number> = { VIEW: 1, BOOK: 2, MANAGE: 3 };

/**
 * Decides which patient a patient-facing request acts for.
 * No header → the caller's own patient (today's behaviour).
 * Header → must be the caller's own patient, or a patient the caller holds an
 * ACTIVE family link to with at least the required level. No caching, so a
 * revoked link stops working on the next request.
 */
@Injectable()
export class ActingPatientService {
  constructor(private readonly dataSource: DataSource) {}

  async resolve(
    userId: string,
    headerValue: string | undefined,
    need: ActingLevel,
  ): Promise<ActingPatientContext | undefined> {
    const own = await this.ownPatientId(userId);
    const requested = String(headerValue ?? '').trim();
    if (!requested || requested === own) {
      return own ? { patientId: own, isSelf: true, linkId: null, permission: 'SELF' } : undefined;
    }
    if (!UUID_RE.test(requested)) throw this.forbidden();

    const [link] = await this.dataSource.query(
      `SELECT id, permission FROM family_link
        WHERE patient_id = $1 AND grantee_user_id = $2 AND status = 'ACTIVE'
          AND (expires_at IS NULL OR expires_at > now() OR kind = 'GUARDIAN')
        LIMIT 1`,
      [requested, userId],
    );
    if (!link || (RANK[link.permission] ?? 0) < RANK[need]) throw this.forbidden();
    return { patientId: requested, isSelf: false, linkId: link.id, permission: link.permission };
  }

  /** Views already logged today (actor:patient), to log the first view only. */
  private readonly seenToday = new Map<string, string>();

  /**
   * Audit of acting for someone else: every change, and the first view of
   * the day per person. Fire-and-forget; never blocks the request.
   */
  audit(userId: string, acting: ActingPatientContext, method: string, route: string) {
    const write = !['GET', 'HEAD', 'OPTIONS'].includes(method.toUpperCase());
    if (!write) {
      const key = `${userId}:${acting.patientId}`;
      const day = new Date().toISOString().slice(0, 10);
      if (this.seenToday.get(key) === day) return;
      if (this.seenToday.size > 50_000) this.seenToday.clear();
      this.seenToday.set(key, day);
    }
    this.dataSource
      .query(
        `INSERT INTO family_audit_log (actor_user_id, patient_id, link_id, action, route) VALUES ($1, $2, $3, $4, $5)`,
        [userId, acting.patientId, acting.linkId, write ? 'ACT_WRITE' : 'ACT_VIEW', `${method} ${route}`.slice(0, 200)],
      )
      .catch(() => undefined);
  }

  private async ownPatientId(userId: string): Promise<string | null> {
    const [row] = await this.dataSource.query(
      `SELECT id FROM patient WHERE user_id = $1 LIMIT 1`,
      [userId],
    );
    return row?.id ?? null;
  }

  private forbidden() {
    return new ForbiddenException({
      code: 'ACTING_PATIENT_FORBIDDEN',
      message: 'You cannot act for this person',
    });
  }
}
