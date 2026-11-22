import { Injectable, Logger } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { AdminAuditLogEntity } from '../entity/admin_audit_log.entity';

const SECRET_KEYS = /pass(word)?|otp|token|secret|signature|receipt/i;

/** Remove secrets and cap size so the log never stores credentials or files. */
export function sanitizeDetails(value: any, depth = 0): any {
  if (value == null || depth > 3) return value ?? null;
  if (Array.isArray(value))
    return value.slice(0, 20).map((v) => sanitizeDetails(v, depth + 1));
  if (typeof value === 'object') {
    const out: Record<string, any> = {};
    for (const [k, v] of Object.entries(value).slice(0, 40)) {
      out[k] = SECRET_KEYS.test(k) ? '[hidden]' : sanitizeDetails(v, depth + 1);
    }
    return out;
  }
  if (typeof value === 'string')
    return value.length > 500 ? `${value.slice(0, 500)}…` : value;
  return value;
}

@Injectable()
export class AdminAuditService {
  private readonly logger = new Logger(AdminAuditService.name);

  constructor(
    @InjectRepository(AdminAuditLogEntity)
    private readonly repo: Repository<AdminAuditLogEntity>,
  ) {}

  /** Never throws: auditing must not break the admin action itself. */
  async record(entry: Partial<AdminAuditLogEntity>) {
    try {
      await this.repo.insert({
        ...entry,
        action: (entry.action || 'UNKNOWN').slice(0, 160),
        details: entry.details ? sanitizeDetails(entry.details) : null,
      });
    } catch (e) {
      this.logger.warn(`Audit write failed: ${(e as Error).message}`);
    }
  }

  async list(params: {
    actorId?: string;
    targetType?: string;
    targetId?: string;
    search?: string;
    page?: number;
    pageSize?: number;
  }) {
    const pg = Math.max(1, Number(params.page) || 1);
    const size = Math.min(100, Math.max(1, Number(params.pageSize) || 30));
    const qb = this.repo
      .createQueryBuilder('l')
      .leftJoin('user', 'u', 'u.id = l.actor_id')
      .addSelect(['u.firstName', 'u.lastName', 'u.email'])
      .orderBy('l.createdAt', 'DESC')
      .offset((pg - 1) * size)
      .limit(size);
    if (params.actorId) qb.andWhere('l.actorId = :a', { a: params.actorId });
    if (params.targetType)
      qb.andWhere('l.targetType = :t', { t: params.targetType });
    if (params.targetId)
      qb.andWhere('l.targetId = :ti', { ti: params.targetId });
    if (params.search)
      qb.andWhere('l.action ILIKE :s', { s: `%${params.search}%` });
    const [{ entities, raw }, total] = await Promise.all([
      qb.getRawAndEntities(),
      qb.getCount(),
    ]);
    const items = entities.map((e, i) => ({
      ...e,
      actor: {
        firstName: raw[i]?.u_firstName ?? null,
        lastName: raw[i]?.u_lastName ?? null,
        email: raw[i]?.u_email ?? null,
      },
    }));
    return { items, total, page: pg, pageSize: size };
  }
}
