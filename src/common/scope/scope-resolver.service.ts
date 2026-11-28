import { Injectable } from '@nestjs/common';
import { DataSource } from 'typeorm';
import { ScopeKind } from './scope.decorator';

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * SQL returning the facility of a resource: a single row with `facility`
 * = the branch id when the resource belongs to a branch (so branch-scoped
 * staff are checked against it), else the clinic id.
 */
const RESOLVERS: Partial<Record<ScopeKind, string>> = {
  department: `SELECT COALESCE(branch_id, clinic_id) AS facility FROM department WHERE id = $1`,
  queue_target: `SELECT COALESCE(branch_id, clinic_id) AS facility FROM department WHERE id = $1
                 UNION ALL SELECT id FROM clinic WHERE id = $1 LIMIT 1`,
  facility_closure: `SELECT COALESCE(branch_id, clinic_id) AS facility FROM facility_closure WHERE id = $1`,
  service_member: `SELECT COALESCE(d.branch_id, d.clinic_id) AS facility FROM service_member m
                     JOIN department d ON d.id = m.service_id WHERE m.id = $1`,
  ward: `SELECT COALESCE(d.branch_id, d.clinic_id) AS facility FROM ward w JOIN department d ON d.id = w.department_id WHERE w.id = $1`,
  room: `SELECT COALESCE(d.branch_id, d.clinic_id) AS facility FROM room r JOIN ward w ON w.id = r.ward_id
           JOIN department d ON d.id = w.department_id WHERE r.id = $1`,
  bed: `SELECT COALESCE(d.branch_id, d.clinic_id) AS facility FROM bed b JOIN room r ON r.id = b.room_id
          JOIN ward w ON w.id = r.ward_id JOIN department d ON d.id = w.department_id WHERE b.id = $1`,
  bed_assignment: `SELECT COALESCE(d.branch_id, d.clinic_id) AS facility FROM bed_assignment a JOIN bed b ON b.id = a.bed_id
          JOIN room r ON r.id = b.room_id JOIN ward w ON w.id = r.ward_id JOIN department d ON d.id = w.department_id
         WHERE a.id = $1`,
  queue_session: `SELECT COALESCE(branch_id, clinic_id) AS facility FROM queue_session WHERE id = $1`,
  queue_ticket: `SELECT COALESCE(s.branch_id, s.clinic_id) AS facility FROM queue_ticket t
                   JOIN queue_session s ON s.id = t.queue_session_id WHERE t.id = $1`,
  priority_category: `SELECT clinic_id AS facility FROM queue_priority_category WHERE id = $1`,
  prescription: `SELECT COALESCE(branch_id, clinic_id) AS facility FROM prescription WHERE id = $1`,
  prescription_item: `SELECT COALESCE(p.branch_id, p.clinic_id) AS facility FROM prescription_item i
                        JOIN prescription p ON p.id = i.prescription_id WHERE i.id = $1`,
  service_request: `SELECT COALESCE(branch_id, clinic_id) AS facility FROM service_request WHERE id = $1`,
  medication_schedule: `SELECT clinic_id AS facility FROM medication_schedule WHERE id = $1`,
  staff: `SELECT COALESCE(branch_id, clinic_id) AS facility FROM clinic_staff WHERE id = $1`,
  stock_item: `SELECT COALESCE(branch_id, clinic_id) AS facility FROM clinic_stock WHERE id = $1`,
  doctor_leave: `SELECT COALESCE(branch_id, clinic_id) AS facility FROM doctor_leave_request WHERE id = $1`,
  prescription_template: `SELECT clinic_id AS facility FROM prescription_template WHERE id = $1`,
  note: `SELECT branch_id AS facility FROM note WHERE id = $1`,
  appointment: `SELECT COALESCE(s.branch_id, a.clinic_id, s.clinic_id) AS facility
                  FROM appointment a LEFT JOIN appointment_slot s ON s.id = a.slot_id WHERE a.id = $1`,
  appointment_slot: `SELECT COALESCE(branch_id, clinic_id) AS facility FROM appointment_slot WHERE id = $1`,
};

@Injectable()
export class ScopeResolver {
  constructor(private readonly dataSource: DataSource) {}

  /** Facility (branch or clinic id) owning the resource, or null if unknown. */
  async facilityOf(kind: ScopeKind, id: string): Promise<string | null> {
    if (!UUID_RE.test(String(id ?? ''))) return null;
    if (kind === 'clinic') return id;
    const sql = RESOLVERS[kind];
    if (!sql) return null;
    const [row] = await this.dataSource.query(sql, [id]);
    return row?.facility ?? null;
  }

  /**
   * Accounts that may always act on a resource regardless of facility:
   * the appointment / slot / prescription's own doctor, the ticket's or
   * prescription's own patient account.
   */
  async ownerUsersOf(kind: string, id: string): Promise<string[]> {
    if (!UUID_RE.test(String(id ?? ''))) return [];
    const sql: Record<string, string> = {
      appointment: `SELECT d.user_id AS u FROM appointment x JOIN doctor d ON d.id = x.doctor_id WHERE x.id = $1`,
      appointment_slot: `SELECT d.user_id AS u FROM appointment_slot x JOIN doctor d ON d.id = x.doctor_id WHERE x.id = $1`,
      queue_ticket: `SELECT user_id AS u FROM queue_ticket WHERE id = $1`,
      prescription: `SELECT d.user_id AS u FROM prescription p JOIN doctor d ON d.id = p.doctor_id WHERE p.id = $1
                     UNION SELECT p.user_id FROM prescription p WHERE p.id = $1`,
      prescription_item: `SELECT d.user_id AS u FROM prescription_item i JOIN prescription p ON p.id = i.prescription_id
                            JOIN doctor d ON d.id = p.doctor_id WHERE i.id = $1`,
    };
    if (!sql[kind]) return [];
    const rows = await this.dataSource.query(sql[kind], [id]);
    return rows.map((r: any) => r.u).filter(Boolean);
  }

  /** Doctor a print configuration belongs to. */
  async doctorOfPrintConfig(id: string): Promise<string | null> {
    if (!UUID_RE.test(String(id ?? ''))) return null;
    const [row] = await this.dataSource.query(`SELECT "doctorId" AS d FROM prescription_print_config WHERE id = $1`, [id]);
    return row?.d ?? null;
  }

  /** Patient a visit letter belongs to. */
  async patientOfLetter(id: string): Promise<string | null> {
    if (!UUID_RE.test(String(id ?? ''))) return null;
    const [row] = await this.dataSource.query(`SELECT patient_id FROM visit_letter WHERE id = $1`, [id]);
    return row?.patient_id ?? null;
  }
}
