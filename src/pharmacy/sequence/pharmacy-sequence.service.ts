import { Injectable } from '@nestjs/common';
import { EntityManager } from 'typeorm';
import { PharmacyDocType } from './pharmacy-sequence.entity';

/** Platform-wide counters (e.g. patient requests) use this pseudo clinic id. */
export const GLOBAL_SEQUENCE_SCOPE = '00000000-0000-0000-0000-000000000000';

@Injectable()
export class PharmacySequenceService {
  /**
   * Returns the next document number, e.g. `SALE-2026-000042`.
   * Must be called with the caller's transaction manager so the number is
   * only consumed if the document is committed. The upsert row-locks the
   * counter, so concurrent callers are serialized per (clinic, type, year).
   */
  async next(
    manager: EntityManager,
    clinicId: string,
    docType: PharmacyDocType,
    date: Date = new Date(),
  ): Promise<string> {
    const year = date.getFullYear();
    const rows: Array<{ last_value: number }> = await manager.query(
      `INSERT INTO pharmacy_sequence (clinic_id, doc_type, year, last_value)
       VALUES ($1, $2, $3, 1)
       ON CONFLICT ON CONSTRAINT "UQ_pharmacy_sequence"
       DO UPDATE SET last_value = pharmacy_sequence.last_value + 1
       RETURNING last_value`,
      [clinicId, docType, year],
    );
    const value = Number(rows[0].last_value);
    return `${docType}-${year}-${String(value).padStart(6, '0')}`;
  }
}
