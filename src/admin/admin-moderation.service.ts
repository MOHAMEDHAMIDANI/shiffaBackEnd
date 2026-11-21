import {
  BadRequestException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { DataSource } from 'typeorm';
import { community_request_status } from 'src/common/enum/all.enum';

/** Reviews and community (entraide) requests posted by users. */
@Injectable()
export class AdminModerationService {
  constructor(private readonly dataSource: DataSource) {}

  async listReviews(q: {
    filter?: string;
    target?: string;
    search?: string;
    page?: number;
    pageSize?: number;
  }) {
    const pg = Math.max(1, Number(q.page) || 1);
    const size = Math.min(100, Math.max(1, Number(q.pageSize) || 25));
    const args: any[] = [];
    const where: string[] = ['1=1'];
    if (q.filter === 'hidden') where.push('r.hidden_at IS NOT NULL');
    else if (q.filter === 'low')
      where.push('r.rating <= 2 AND r.hidden_at IS NULL');
    else if (q.filter === 'comments')
      where.push(`COALESCE(TRIM(r.comment), '') <> '' AND r.hidden_at IS NULL`);
    if (q.target === 'doctor') where.push('r.doctor_id IS NOT NULL');
    if (q.target === 'branch') where.push('r.branch_id IS NOT NULL');
    if (q.search) {
      args.push(`%${q.search}%`);
      where.push(`(r.comment ILIKE $${args.length} OR (u."firstName" || ' ' || u."lastName") ILIKE $${args.length}
                   OR (du."firstName" || ' ' || du."lastName") ILIKE $${args.length} OR c.name ILIKE $${args.length})`);
    }
    const base = `
      FROM ratings r
      LEFT JOIN "user" u ON u.id = r."userId"
      LEFT JOIN doctor d ON d.id = r.doctor_id LEFT JOIN "user" du ON du.id = d.user_id
      LEFT JOIN clinic_branch b ON b.id = r.branch_id LEFT JOIN clinic c ON c.id = b.clinic_id
      WHERE ${where.join(' AND ')}`;
    const [items, [{ total }], [stats]] = await Promise.all([
      this.dataSource.query(
        `SELECT r.id, r.rating, r.comment, r."createdAt", r.hidden_at AS "hiddenAt",
                r."userId", u."firstName", u."lastName",
                d.id AS "doctorId", du."firstName" AS "doctorFirstName", du."lastName" AS "doctorLastName",
                c.id AS "clinicId", c.name AS "clinicName"
           ${base} ORDER BY r."createdAt" DESC LIMIT ${size} OFFSET ${(pg - 1) * size}`,
        args,
      ),
      this.dataSource.query(`SELECT COUNT(*)::int AS total ${base}`, args),
      this.dataSource.query(`
        SELECT COUNT(*)::int AS total,
               COUNT(*) FILTER (WHERE hidden_at IS NOT NULL)::int AS hidden,
               COUNT(*) FILTER (WHERE rating <= 2 AND hidden_at IS NULL)::int AS low,
               ROUND(AVG(rating) FILTER (WHERE hidden_at IS NULL)::numeric, 2) AS average
          FROM ratings`),
    ]);
    return {
      items,
      total,
      page: pg,
      pageSize: size,
      stats: { ...stats, average: Number(stats.average || 0) },
    };
  }

  /** Hide or show a review, then refresh the doctor / branch average. */
  async setReviewHidden(id: string, hidden: boolean) {
    const [r] = await this.dataSource.query(
      `SELECT id, doctor_id, branch_id FROM ratings WHERE id = $1`,
      [id],
    );
    if (!r) throw new NotFoundException('Review not found');
    await this.dataSource.query(
      `UPDATE ratings SET hidden_at = ${hidden ? 'now()' : 'NULL'} WHERE id = $1`,
      [id],
    );
    await this.recompute(r.doctor_id, r.branch_id);
    return { id, hidden };
  }

  async deleteReview(id: string) {
    const [r] = await this.dataSource.query(
      `SELECT id, doctor_id, branch_id FROM ratings WHERE id = $1`,
      [id],
    );
    if (!r) throw new NotFoundException('Review not found');
    await this.dataSource.query(`DELETE FROM ratings WHERE id = $1`, [id]);
    await this.recompute(r.doctor_id, r.branch_id);
    return { id, deleted: true };
  }

  private async recompute(doctorId?: string | null, branchId?: string | null) {
    if (doctorId) {
      await this.dataSource.query(
        `UPDATE doctor SET rating = COALESCE((SELECT AVG(rating) FROM ratings WHERE doctor_id = $1 AND hidden_at IS NULL), 0),
                           "ratingCount" = (SELECT COUNT(*) FROM ratings WHERE doctor_id = $1 AND hidden_at IS NULL)
          WHERE id = $1`,
        [doctorId],
      );
    }
    if (branchId) {
      await this.dataSource.query(
        `UPDATE clinic_branch SET rating = COALESCE((SELECT AVG(rating) FROM ratings WHERE branch_id = $1 AND hidden_at IS NULL), 0),
                                  "ratingCount" = (SELECT COUNT(*) FROM ratings WHERE branch_id = $1 AND hidden_at IS NULL)
          WHERE id = $1`,
        [branchId],
      );
    }
  }

  // ─── Community requests ────────────────────────────────────────────────

  async listCommunity(q: {
    status?: string;
    category?: string;
    search?: string;
    page?: number;
    pageSize?: number;
  }) {
    const pg = Math.max(1, Number(q.page) || 1);
    const size = Math.min(100, Math.max(1, Number(q.pageSize) || 25));
    const args: any[] = [];
    const where: string[] = ['1=1'];
    if (q.status) {
      args.push(q.status);
      where.push(`cr.status::text = $${args.length}`);
    }
    if (q.category) {
      args.push(q.category);
      where.push(`cr.category::text = $${args.length}`);
    }
    if (q.search) {
      args.push(`%${q.search}%`);
      where.push(
        `(cr.title ILIKE $${args.length} OR cr.description ILIKE $${args.length} OR cr.wilaya ILIKE $${args.length})`,
      );
    }
    const base = `FROM community_request cr LEFT JOIN "user" u ON u.id = cr.requester_id WHERE ${where.join(' AND ')}`;
    const [items, [{ total }], byStatus] = await Promise.all([
      this.dataSource.query(
        `SELECT cr.id, cr.title, cr.description, cr.category, cr.urgency, cr.status, cr.wilaya, cr."locationLabel",
                cr."responseCount", cr."peopleNeeded", cr."expiresAt", cr."createdAt", cr.photos,
                u.id AS "requesterId", u."firstName", u."lastName", u."phoneNumber"
           ${base} ORDER BY cr."createdAt" DESC LIMIT ${size} OFFSET ${(pg - 1) * size}`,
        args,
      ),
      this.dataSource.query(`SELECT COUNT(*)::int AS total ${base}`, args),
      this.dataSource.query(
        `SELECT status, COUNT(*)::int AS n FROM community_request GROUP BY status`,
      ),
    ]);
    return {
      items,
      total,
      page: pg,
      pageSize: size,
      byStatus: Object.fromEntries(
        byStatus.map((r: any) => [r.status, Number(r.n)]),
      ),
    };
  }

  async communityResponses(id: string) {
    return this.dataSource.query(
      `SELECT r.id, r.message, r."contactPhone", r."createdAt", u.id AS "userId", u."firstName", u."lastName"
         FROM community_response r LEFT JOIN "user" u ON u.id = r.responder_id
        WHERE r.request_id = $1 ORDER BY r."createdAt"`,
      [id],
    );
  }

  async setCommunityStatus(id: string, status: string) {
    const allowed = [
      community_request_status.ACTIVE,
      community_request_status.CANCELLED,
      community_request_status.MODERATION,
      community_request_status.FULFILLED,
    ] as string[];
    if (!allowed.includes(status))
      throw new BadRequestException('Unknown status');
    const res = await this.dataSource.query(
      `UPDATE community_request SET status = $2, "updatedAt" = now() WHERE id = $1 RETURNING id, status`,
      [id, status],
    );
    const row = res?.[0]?.[0] ?? res?.[0];
    if (!row) throw new NotFoundException('Request not found');
    return row;
  }

  async deleteCommunity(id: string) {
    const res = await this.dataSource.query(
      `DELETE FROM community_request WHERE id = $1 RETURNING id`,
      [id],
    );
    const row = res?.[0]?.[0] ?? res?.[0];
    if (!row) throw new NotFoundException('Request not found');
    return { id, deleted: true };
  }
}
