import { DataSource, EntityManager } from 'typeorm';

/** What the screens show about redoing an exam. */
export interface RedoLinks {
  /** The exam this one redoes. */
  redoOf: { orderId: string; accessionNumber: string; reason: string | null } | null;
  /** The newest exam that redoes this one. */
  redoneBy: { orderId: string; accessionNumber: string; status: string } | null;
  /** Studies that arrived after the exam was sent and wait for a decision. */
  pendingImages: number;
  /** Image sets replaced before the exam was sent. */
  replacedImages: number;
}

/** Redo state of imaging exams, only for those that have one. */
export async function redoLinks(db: DataSource | EntityManager, orderIds: string[]): Promise<Map<string, RedoLinks>> {
  const out = new Map<string, RedoLinks>();
  if (!orderIds.length) return out;
  const rows: any[] = await db.query(
    `SELECT o.id, o.repeat_reason, p.id AS of_id, p.accession_number AS of_no,
            n.id AS by_id, n.accession_number AS by_no, n.status AS by_status,
            COALESCE(i.pending, 0)::int AS pending, COALESCE(i.replaced, 0)::int AS replaced
       FROM ancillary_order o
       LEFT JOIN ancillary_order p ON p.id = o.repeat_of_order_id
       LEFT JOIN LATERAL (
         SELECT r.id, r.accession_number, r.status FROM ancillary_order r
          WHERE r.repeat_of_order_id = o.id AND r.status NOT IN ('CANCELLED', 'REJECTED')
          ORDER BY r.created_at DESC LIMIT 1
       ) n ON true
       LEFT JOIN LATERAL (
         SELECT count(*) FILTER (WHERE s.review_state = 'PENDING') AS pending,
                count(*) FILTER (WHERE s.superseded_at IS NOT NULL) AS replaced
           FROM imaging_study s WHERE s.order_id = o.id
       ) i ON true
      WHERE o.id = ANY($1::uuid[])
        AND (p.id IS NOT NULL OR n.id IS NOT NULL OR i.pending > 0 OR i.replaced > 0)`,
    [orderIds],
  );
  for (const r of rows) {
    out.set(r.id, {
      redoOf: r.of_id ? { orderId: r.of_id, accessionNumber: r.of_no, reason: r.repeat_reason ?? null } : null,
      redoneBy: r.by_id ? { orderId: r.by_id, accessionNumber: r.by_no, status: r.by_status } : null,
      pendingImages: r.pending,
      replacedImages: r.replaced,
    });
  }
  return out;
}
