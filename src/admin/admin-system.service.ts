import { Injectable } from '@nestjs/common';
import { DataSource } from 'typeorm';
import { MemoryCacheService } from 'src/cache/memory-cache.service';
import { StorageService } from 'src/storage/storage.service';

const num = (v: any) => (v == null ? 0 : Number(v));

/** Health of the platform: database, cache, storage, background jobs. */
@Injectable()
export class AdminSystemService {
  constructor(
    private readonly dataSource: DataSource,
    private readonly cache: MemoryCacheService,
    private readonly storage: StorageService,
  ) {}

  private async timed<T>(fn: () => Promise<T>) {
    const t0 = Date.now();
    try {
      const value = await fn();
      return { ok: true, ms: Date.now() - t0, value };
    } catch (e: any) {
      return { ok: false, ms: Date.now() - t0, error: e?.message || 'failed' };
    }
  }

  async health() {
    const [db, cache, storage, [size], [queue], tables] = await Promise.all([
      this.timed(() => this.dataSource.query('SELECT 1')),
      this.timed(async () => {
        await this.cache.set('admin:healthcheck', String(Date.now()), 'EX', 60);
        return this.cache.get('admin:healthcheck');
      }),
      this.storage.ping(),
      this.dataSource.query(
        `SELECT pg_database_size(current_database()) AS bytes`,
      ),
      this.dataSource
        .query(
          `SELECT COUNT(*) FILTER (WHERE state IN ('created','retry'))::int AS waiting,
                  COUNT(*) FILTER (WHERE state = 'active')::int AS active,
                  COUNT(*) FILTER (WHERE state = 'failed' AND created_on > now() - interval '24 hours')::int AS "failed24h",
                  COUNT(*) FILTER (WHERE state = 'completed' AND completed_on > now() - interval '24 hours')::int AS "completed24h"
             FROM pgboss.job`,
        )
        .catch(() => [{}]),
      this.dataSource.query(
        `SELECT relname AS table, n_live_tup::bigint AS rows
           FROM pg_stat_user_tables ORDER BY n_live_tup DESC LIMIT 12`,
      ),
    ]);
    const mem = process.memoryUsage();
    return {
      checks: {
        database: { ok: db.ok, ms: db.ms, error: (db as any).error },
        cache: { ok: cache.ok, ms: cache.ms, error: (cache as any).error },
        storage,
      },
      server: {
        uptimeSeconds: Math.round(process.uptime()),
        node: process.version,
        env: process.env.NODE_ENV || 'development',
        memoryMb: Math.round(mem.rss / 1048576),
        heapMb: Math.round(mem.heapUsed / 1048576),
      },
      database: {
        sizeMb: Math.round(num(size?.bytes) / 1048576),
        largestTables: tables.map((t: any) => ({
          table: t.table,
          rows: num(t.rows),
        })),
      },
      queue: {
        waiting: num(queue?.waiting),
        active: num(queue?.active),
        failed24h: num(queue?.failed24h),
        completed24h: num(queue?.completed24h),
      },
    };
  }

  /** Scheduled jobs with their last run and recent failures (pg-boss). */
  async jobs() {
    const [schedules, stats, failures, logs] = await Promise.all([
      this.dataSource
        .query(`SELECT name, cron FROM pgboss.schedule ORDER BY name`)
        .catch(() => []),
      this.dataSource
        .query(
          `SELECT name,
                  MAX(completed_on) FILTER (WHERE state = 'completed') AS "lastSuccess",
                  MAX(created_on) FILTER (WHERE state = 'failed') AS "lastFailure",
                  COUNT(*) FILTER (WHERE state = 'completed' AND completed_on > now() - interval '24 hours')::int AS "runs24h",
                  COUNT(*) FILTER (WHERE state = 'failed' AND created_on > now() - interval '24 hours')::int AS "failed24h",
                  ROUND(AVG(EXTRACT(EPOCH FROM (completed_on - started_on)) * 1000)
                        FILTER (WHERE state = 'completed' AND completed_on > now() - interval '24 hours'))::int AS "avgMs"
             FROM pgboss.job GROUP BY name`,
        )
        .catch(() => []),
      this.dataSource
        .query(
          `SELECT id, name, created_on AS "createdOn", retry_count AS "retries", LEFT(output::text, 500) AS error
             FROM pgboss.job WHERE state = 'failed' ORDER BY created_on DESC LIMIT 30`,
        )
        .catch(() => []),
      this.dataSource.query(
        `SELECT id, job_name AS "jobName", status, records_processed AS "records", error_message AS error, executed_at AS "executedAt"
           FROM job_execution_log ORDER BY executed_at DESC LIMIT 30`,
      ),
    ]);
    const byName = new Map<string, any>(stats.map((s: any) => [s.name, s]));
    const scheduled = schedules.map((s: any) => ({
      name: s.name,
      cron: s.cron,
      ...(byName.get(s.name) || {}),
    }));
    const others = stats
      .filter(
        (s: any) =>
          !schedules.some((x: any) => x.name === s.name) &&
          !String(s.name).startsWith('__'),
      )
      .map((s: any) => ({ ...s, cron: null }));
    return { jobs: [...scheduled, ...others], failures, logs };
  }

  async staffAudit(q: { clinicId?: string; page?: number }) {
    const pg = Math.max(1, Number(q.page) || 1);
    const args: any[] = [];
    let where = '';
    if (q.clinicId) {
      args.push(q.clinicId);
      where = `WHERE l.clinic_id = $1`;
    }
    const [items, [{ total }]] = await Promise.all([
      this.dataSource.query(
        `SELECT l.id, l.action, l.old_values AS "oldValues", l.new_values AS "newValues", l."createdAt",
                c.id AS "clinicId", c.name AS "clinicName",
                cb."firstName" AS "byFirstName", cb."lastName" AS "byLastName",
                su."firstName" AS "staffFirstName", su."lastName" AS "staffLastName", s.role AS "staffRole"
           FROM clinic_staff_audit_log l
           LEFT JOIN clinic c ON c.id = l.clinic_id
           LEFT JOIN "user" cb ON cb.id = l.changed_by_id
           LEFT JOIN clinic_staff s ON s.id = l.staff_id
           LEFT JOIN "user" su ON su.id = s.user_id
           ${where} ORDER BY l."createdAt" DESC LIMIT 30 OFFSET ${(pg - 1) * 30}`,
        args,
      ),
      this.dataSource.query(
        `SELECT COUNT(*)::int AS total FROM clinic_staff_audit_log l ${where}`,
        args,
      ),
    ]);
    return { items, total, page: pg, pageSize: 30 };
  }
}
