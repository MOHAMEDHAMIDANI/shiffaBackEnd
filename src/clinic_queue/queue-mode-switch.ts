import { HttpException, HttpStatus } from '@nestjs/common';
import { queryRows } from 'src/common/utils/query-rows';

/** Something that runs raw SQL: a DataSource or a transaction's EntityManager. */
type Sql = { query: (sql: string, params?: any[]) => Promise<any> };

/** Tickets of patients not served yet. */
export const UNSERVED_TICKET = ['WAITING', 'CALLED', 'IN_PROGRESS', 'ON_HOLD'];

export type QueueLayout = 'SHARED' | 'PER_DOCTOR';

/** Open queues of the layout `target` no longer uses (SQL condition on alias s). */
export function staleLayoutCondition(target: QueueLayout): string {
  return target === 'SHARED' ? 's.doctor_id IS NOT NULL' : 's.doctor_id IS NULL';
}

/**
 * Waiting patients that cannot go to a doctor's queue when the branch switches
 * to one queue per doctor: no doctor took them and the branch has more than
 * one doctor (with a single doctor they all go to him).
 */
export async function patientsWithoutDoctor(sql: Sql, branchId: string): Promise<number> {
  const [doctors] = await sql.query(
    `SELECT count(*)::int AS n FROM doctor_branch_associations WHERE branch_id = $1 AND "isActive" = true`,
    [branchId],
  );
  if ((doctors?.n ?? 0) <= 1) return 0;
  const [row] = await sql.query(
    `SELECT count(*)::int AS n FROM queue_ticket t JOIN queue_session s ON s.id = t.queue_session_id
      WHERE s.branch_id = $1 AND s.service_id IS NULL AND s.doctor_id IS NULL
        AND s.status::text IN ('OPEN', 'PAUSED')
        AND t.status::text = ANY($2) AND t.assigned_doctor_id IS NULL`,
    [branchId, UNSERVED_TICKET],
  );
  return row?.n ?? 0;
}

/**
 * The agenda mode also sets the queue layout (one shared queue, or one queue
 * per doctor). Before switching to `target`:
 *  - to per doctor, waiting patients no doctor took stop the switch (nobody
 *    can tell which doctor's queue they belong to): QUEUE_PATIENTS_NEED_DOCTOR;
 *  - open queues of the old layout with nobody waiting are closed now;
 *  - queues with patients stay open until the switch is saved, then
 *    QueueService.carryOverAfterModeSwitch moves the patients into the new
 *    layout (same order, same status) and closes them.
 * Department (service) queues do not depend on the agenda mode: untouched.
 * Returns the ids of the queues it closed.
 */
export async function settleQueuesForModeSwitch(sql: Sql, branchId: string, target: QueueLayout): Promise<string[]> {
  if (target === 'PER_DOCTOR') {
    const orphans = await patientsWithoutDoctor(sql, branchId);
    if (orphans > 0) {
      throw new HttpException(
        {
          code: 'QUEUE_PATIENTS_NEED_DOCTOR',
          count: orphans,
          message: `${orphans} waiting patient(s) have no doctor yet: assign them before switching to one queue per doctor`,
        },
        HttpStatus.CONFLICT,
      );
    }
  }
  const closed = queryRows<{ id: string }>(
    await sql.query(
      `UPDATE queue_session s SET status = 'CLOSED', "closedAt" = now()
        WHERE s.branch_id = $1 AND s.service_id IS NULL AND s.status::text IN ('OPEN', 'PAUSED')
          AND ${staleLayoutCondition(target)}
          AND NOT EXISTS (SELECT 1 FROM queue_ticket t WHERE t.queue_session_id = s.id AND t.status::text = ANY($2))
        RETURNING s.id`,
      [branchId, UNSERVED_TICKET],
    ),
  );
  return closed.map((r) => r.id);
}
