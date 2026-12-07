import { HttpException, HttpStatus } from '@nestjs/common';
import { queryRows } from 'src/common/utils/query-rows';

/** Something that runs raw SQL: a DataSource or a transaction's EntityManager. */
type Sql = { query: (sql: string, params?: any[]) => Promise<any> };

/** Tickets of patients not served yet. */
const UNSERVED = ['WAITING', 'CALLED', 'IN_PROGRESS', 'ON_HOLD'];

/**
 * The agenda mode also sets the queue layout (one shared queue, or one queue
 * per doctor). Before switching it:
 *  - patients still waiting in an open queue of this branch stop the switch
 *    (their printed numbers must stay valid): QUEUE_HAS_PATIENTS;
 *  - open queues with nobody waiting are closed, so none is left behind under
 *    the old layout where no screen shows it.
 * Department (service) queues do not depend on the agenda mode: untouched.
 * Returns the ids of the queues it closed.
 */
export async function settleQueuesForModeSwitch(sql: Sql, branchId: string): Promise<string[]> {
  const open: { id: string; waiting: number }[] = await sql.query(
    `SELECT s.id,
            (SELECT count(*)::int FROM queue_ticket t
              WHERE t.queue_session_id = s.id AND t.status::text = ANY($2)) AS waiting
       FROM queue_session s
      WHERE s.branch_id = $1 AND s.service_id IS NULL AND s.status::text IN ('OPEN', 'PAUSED')`,
    [branchId, UNSERVED],
  );
  const waiting = open.reduce((n, s) => n + (s.waiting || 0), 0);
  if (waiting > 0) {
    throw new HttpException(
      { code: 'QUEUE_HAS_PATIENTS', count: waiting, message: `${waiting} patient(s) still waiting in the queue: serve them before changing the agenda mode` },
      HttpStatus.CONFLICT,
    );
  }
  if (!open.length) return [];
  const closed = queryRows<{ id: string }>(
    await sql.query(
      `UPDATE queue_session SET status = 'CLOSED', "closedAt" = now() WHERE id = ANY($1) RETURNING id`,
      [open.map((s) => s.id)],
    ),
  );
  return closed.map((r) => r.id);
}
