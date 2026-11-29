import { BadRequestException, ForbiddenException, Injectable, Logger, NotFoundException, UnauthorizedException } from '@nestjs/common';
import { DataSource, In } from 'typeorm';
import { PatientEntity } from 'src/patient/entity/patient.entity';
import { EventEmitter2 } from '@nestjs/event-emitter';
import * as crypto from 'crypto';
import { notification_category, NotificationChannel } from 'src/common/enum/all.enum';
import { patientNotificationRecipients } from 'src/patient/patient-recipients';
import { LabScope } from './lab-scope.service';
import { LabOrderService } from './lab-order.service';
import { qcZ, REJECTING_RULES, westgard } from './lab-rules';
import { queryRows } from 'src/common/utils/query-rows';

const sha = (v: string) => crypto.createHash('sha256').update(v).digest('hex');
const DAY = /^\d{4}-\d{2}-\d{2}$/;

/**
 * LIS phases B3/B4 beside the main workflow:
 *  - internal quality control (Levey-Jennings / Westgard), which can block
 *    technical validation of a test;
 *  - home sampling requests;
 *  - analyzers connected through the Shiffa gateway (ASTM / HL7).
 */
@Injectable()
export class LabExtrasService {
  private readonly logger = new Logger(LabExtrasService.name);

  constructor(
    private readonly dataSource: DataSource,
    private readonly orders: LabOrderService,
    private readonly events: EventEmitter2,
  ) {}

  // ─── Quality control ───────────────────────────────────────────────────────

  async qcMaterials(clinicId: string) {
    return this.dataSource.query(
      `SELECT m.id, m.name, m.level, m.lot, m.target_mean::float AS "targetMean", m.target_sd::float AS "targetSd",
              m.expires_on AS "expiresOn", m.active, t.id AS "testId", t.code AS "testCode", t.name_fr AS "testName", t.unit,
              (SELECT row_to_json(r) FROM (SELECT value::float, z::float, rules, rejected, run_at AS "runAt"
                 FROM lab_qc_run WHERE material_id = m.id ORDER BY run_at DESC LIMIT 1) r) AS "lastRun"
         FROM lab_qc_material m JOIN lab_test t ON t.id = m.test_id
        WHERE m.clinic_id = $1
        ORDER BY m.active DESC, t.section, t.code, m.level`,
      [clinicId],
    );
  }

  async saveMaterial(clinicId: string, dto: any, id?: string) {
    if (id) {
      const res = await this.dataSource.query(
        `UPDATE lab_qc_material SET name = COALESCE($3, name), lot = COALESCE($4, lot), target_mean = COALESCE($5, target_mean),
                target_sd = COALESCE($6, target_sd), expires_on = COALESCE($7::date, expires_on), active = COALESCE($8, active)
          WHERE id = $1 AND clinic_id = $2 RETURNING id`,
        [id, clinicId, dto.name ?? null, dto.lot ?? null, dto.targetMean ?? null, dto.targetSd ?? null, dto.expiresOn ?? null, dto.active ?? null],
      );
      if (!queryRows(res).length) throw new NotFoundException('Control material not found');
      return { id };
    }
    if (!(dto.targetSd > 0)) throw new BadRequestException('The SD must be above 0');
    const [test] = await this.dataSource.query(`SELECT id FROM lab_test WHERE id = $1`, [dto.testId]);
    if (!test) throw new BadRequestException('Unknown test');
    const [row] = await this.dataSource.query(
      `INSERT INTO lab_qc_material (clinic_id, test_id, name, level, lot, target_mean, target_sd, expires_on)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8::date) RETURNING id`,
      [clinicId, dto.testId, dto.name, dto.level ?? 'NORMAL', dto.lot ?? null, dto.targetMean, dto.targetSd, dto.expiresOn ?? null],
    );
    return { id: row.id };
  }

  /** Record a control value; Westgard rules decide whether the run is rejected. */
  async addRun(clinicId: string, materialId: string, userId: string, value: number, comment?: string) {
    const [m] = await this.dataSource.query(
      `SELECT id, target_mean::float AS mean, target_sd::float AS sd FROM lab_qc_material WHERE id = $1 AND clinic_id = $2`,
      [materialId, clinicId],
    );
    if (!m) throw new NotFoundException('Control material not found');
    if (!Number.isFinite(value)) throw new BadRequestException('Give the control value');
    const prev: Array<{ z: number }> = await this.dataSource.query(
      `SELECT z::float FROM lab_qc_run WHERE material_id = $1 ORDER BY run_at DESC LIMIT 9`,
      [materialId],
    );
    const z = Math.round(qcZ(value, m.mean, m.sd) * 1000) / 1000;
    const rules = westgard(z, prev.map((p) => p.z).reverse());
    const rejected = rules.some((r) => REJECTING_RULES.includes(r));
    await this.dataSource.query(
      `INSERT INTO lab_qc_run (material_id, value, z, rules, rejected, comment, entered_by) VALUES ($1, $2, $3, $4, $5, $6, $7)`,
      [materialId, value, z, rules, rejected, comment?.slice(0, 500) ?? null, userId],
    );
    return { z, rules, rejected };
  }

  /** Levey-Jennings data: the last 60 runs. */
  async qcChart(clinicId: string, materialId: string) {
    const [m] = await this.dataSource.query(
      `SELECT m.id, m.name, m.level, m.target_mean::float AS mean, m.target_sd::float AS sd, t.name_fr AS "testName", t.unit
         FROM lab_qc_material m JOIN lab_test t ON t.id = m.test_id WHERE m.id = $1 AND m.clinic_id = $2`,
      [materialId, clinicId],
    );
    if (!m) throw new NotFoundException('Control material not found');
    const runs = await this.dataSource.query(
      `SELECT id, value::float, z::float, rules, rejected, comment, run_at AS "runAt"
         FROM (SELECT * FROM lab_qc_run WHERE material_id = $1 ORDER BY run_at DESC LIMIT 60) r ORDER BY run_at`,
      [materialId],
    );
    return { material: m, runs };
  }

  /**
   * Tests whose latest control run (any active material) was rejected: their
   * results cannot be validated until a passing run is recorded.
   */
  async blockedTests(clinicId: string, testIds: string[]): Promise<Map<string, string[]>> {
    if (!testIds.length) return new Map();
    const rows: Array<{ test_id: string; name: string; rules: string[] }> = await this.dataSource.query(
      `SELECT m.test_id, m.name, r.rules
         FROM lab_qc_material m
         JOIN LATERAL (SELECT rejected, rules FROM lab_qc_run WHERE material_id = m.id ORDER BY run_at DESC LIMIT 1) r ON true
        WHERE m.clinic_id = $1 AND m.active = true AND m.test_id = ANY($2::uuid[]) AND r.rejected = true`,
      [clinicId, testIds],
    ).catch(() => []);
    const map = new Map<string, string[]>();
    for (const r of rows) map.set(r.test_id, [...(map.get(r.test_id) ?? []), `${r.name} (${(r.rules ?? []).join(', ')})`]);
    return map;
  }

  // ─── Home sampling ─────────────────────────────────────────────────────────

  private async homeSamplingEnabled(clinicId: string): Promise<boolean> {
    const [c] = await this.dataSource.query(`SELECT facility_config AS cfg FROM clinic WHERE id = $1`, [clinicId]).catch(() => []);
    return !!c?.cfg?.homeSampling;
  }

  async setHomeSampling(clinicId: string, enabled: boolean) {
    await this.dataSource.query(
      `UPDATE clinic SET facility_config = COALESCE(facility_config, '{}'::jsonb) || jsonb_build_object('homeSampling', $2::boolean) WHERE id = $1`,
      [clinicId, enabled],
    );
    return { homeSampling: enabled };
  }

  async homeSamplingStatus(clinicId: string) {
    return { homeSampling: await this.homeSamplingEnabled(clinicId) };
  }

  /** A patient (or family member with MANAGE) asks for a sample taken at home. */
  async requestHomeVisit(patientId: string, userId: string, dto: any) {
    if (!(await this.homeSamplingEnabled(dto.clinicId))) throw new BadRequestException('This lab does not take samples at home');
    if (!DAY.test(dto.preferredDate) || dto.preferredDate < new Date().toISOString().slice(0, 10)) {
      throw new BadRequestException('Choose a date from today');
    }
    if (!dto.address?.trim()) throw new BadRequestException('Give the address');
    const [row] = await this.dataSource.query(
      `INSERT INTO lab_home_visit (clinic_id, branch_id, patient_id, requested_by_user_id, address, phone, wilaya, preferred_date, preferred_slot, note, prescription_document_id)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11) RETURNING id`,
      [
        dto.clinicId,
        dto.branchId ?? null,
        patientId,
        userId,
        dto.address.trim().slice(0, 500),
        dto.phone?.trim().slice(0, 30) ?? null,
        dto.wilaya?.trim().slice(0, 60) ?? null,
        dto.preferredDate,
        dto.preferredSlot === 'AFTERNOON' ? 'AFTERNOON' : 'MORNING',
        dto.note?.trim().slice(0, 1000) ?? null,
        dto.prescriptionDocumentId ?? null,
      ],
    );
    const staff: Array<{ user_id: string }> = await this.dataSource
      .query(
        `SELECT DISTINCT user_id FROM clinic_staff WHERE clinic_id = $1 AND status = 'ACTIVE'
         UNION SELECT user_id FROM facility_ownership WHERE clinic_id = $1 AND is_active = true LIMIT 50`,
        [dto.clinicId],
      )
      .catch(() => []);
    if (staff.length) {
      this.events.emit('notification.dispatch', {
        type: 'lis.home.requested',
        category: notification_category.GENERAL_ALERT,
        recipientIds: staff.map((s) => s.user_id),
        title: 'Prélèvement à domicile demandé',
        message: `Pour le ${dto.preferredDate} (${dto.preferredSlot === 'AFTERNOON' ? 'après-midi' : 'matin'})`,
        data: { route: '/Lab/HomeVisits' },
        channels: [NotificationChannel.IN_APP],
      });
    }
    return { id: row.id };
  }

  async myHomeVisits(patientId: string) {
    return this.dataSource.query(
      `SELECT h.id, h.status, h.preferred_date AS "preferredDate", h.preferred_slot AS "preferredSlot", h.scheduled_at AS "scheduledAt",
              h.clinic_id AS "clinicId", c.name AS "labName", h.created_at AS "createdAt", h.cancel_reason AS "cancelReason"
         FROM lab_home_visit h JOIN clinic c ON c.id = h.clinic_id
        WHERE h.patient_id = $1 ORDER BY h.created_at DESC LIMIT 50`,
      [patientId],
    );
  }

  async cancelMyHomeVisit(patientId: string, id: string) {
    const res = await this.dataSource.query(
      `UPDATE lab_home_visit SET status = 'CANCELLED', cancel_reason = 'Annulé par le patient'
        WHERE id = $1 AND patient_id = $2 AND status IN ('REQUESTED', 'SCHEDULED') RETURNING id`,
      [id, patientId],
    );
    if (!queryRows(res).length) throw new NotFoundException('Request not found');
    return { ok: true };
  }

  async labHomeVisits(scope: LabScope, status?: string) {
    const rows: any[] = await this.dataSource.query(
      `SELECT h.id, h.status, h.preferred_date AS "preferredDate", h.preferred_slot AS "preferredSlot", h.scheduled_at AS "scheduledAt",
              h.address, h.phone, h.wilaya, h.note, h.patient_id AS "patientId", h.collector_user_id AS "collectorUserId",
              h.prescription_document_id AS "prescriptionDocumentId", h.order_id AS "orderId",
              u."firstName" AS "collectorFirstName", u."lastName" AS "collectorLastName"
         FROM lab_home_visit h LEFT JOIN "user" u ON u.id = h.collector_user_id
        WHERE h.clinic_id = $1 AND ($2::uuid IS NULL OR h.branch_id IS NULL OR h.branch_id = $2::uuid)
          AND ($3::text IS NULL OR h.status = $3)
        ORDER BY h.preferred_date, h.created_at LIMIT 300`,
      [scope.clinicId, scope.branchId, status ?? null],
    );
    const ids = [...new Set(rows.map((r) => r.patientId))];
    const ps = ids.length
      ? await this.dataSource.getRepository(PatientEntity).findBy({ id: In(ids) })
      : [];
    const byId = new Map((ps as any[]).map((p) => [p.id, p]));
    return rows.map((r) => {
      const p: any = byId.get(r.patientId);
      return { ...r, patient: p ? { id: p.id, firstName: p.firstName, lastName: p.lastName, dateOfBirth: p.dateOfBirth } : null };
    });
  }

  async updateHomeVisit(scope: LabScope, id: string, dto: { status?: string; scheduledAt?: string; collectorUserId?: string | null; cancelReason?: string }) {
    const [h] = await this.dataSource.query(`SELECT id, patient_id, status FROM lab_home_visit WHERE id = $1 AND clinic_id = $2`, [id, scope.clinicId]);
    if (!h) throw new NotFoundException('Request not found');
    const status = dto.status && ['SCHEDULED', 'DONE', 'CANCELLED'].includes(dto.status) ? dto.status : null;
    await this.dataSource.query(
      `UPDATE lab_home_visit SET status = COALESCE($2, status), scheduled_at = COALESCE($3::timestamptz, scheduled_at),
              collector_user_id = CASE WHEN $4::boolean THEN $5::uuid ELSE collector_user_id END,
              cancel_reason = COALESCE($6, cancel_reason), branch_id = COALESCE(branch_id, $7::uuid)
        WHERE id = $1`,
      [id, status, dto.scheduledAt ?? null, dto.collectorUserId !== undefined, dto.collectorUserId ?? null, dto.cancelReason?.slice(0, 300) ?? null, scope.branchId],
    );
    if (status === 'SCHEDULED' || status === 'CANCELLED') {
      const recipientIds = await patientNotificationRecipients(this.dataSource, h.patient_id);
      if (recipientIds.length) {
        this.events.emit('notification.dispatch', {
          type: 'lis.home.updated',
          category: notification_category.GENERAL_ALERT,
          recipientIds,
          title: status === 'SCHEDULED' ? 'Prélèvement à domicile confirmé' : 'Prélèvement à domicile annulé',
          message: status === 'SCHEDULED' && dto.scheduledAt ? new Date(dto.scheduledAt).toLocaleString('fr-FR', { dateStyle: 'full', timeStyle: 'short' }) : dto.cancelReason ?? '',
          data: { route: '/User/LabResults' },
          channels: [NotificationChannel.IN_APP, NotificationChannel.SMS],
        });
      }
    }
    return { ok: true };
  }

  // ─── Analyzers ─────────────────────────────────────────────────────────────

  async instruments(clinicId: string) {
    const rows = await this.dataSource.query(
      `SELECT i.id, i.name, i.protocol, i.port, i.host, i.active, i.last_seen_at AS "lastSeenAt", i.last_error AS "lastError",
              COALESCE(json_agg(json_build_object('code', c.instrument_code, 'testId', c.test_id, 'testCode', t.code, 'factor', c.factor::float))
                FILTER (WHERE c.instrument_code IS NOT NULL), '[]') AS codes
         FROM lab_instrument i
         LEFT JOIN lab_instrument_code c ON c.instrument_id = i.id
         LEFT JOIN lab_test t ON t.id = c.test_id
        WHERE i.clinic_id = $1 GROUP BY i.id ORDER BY i.created_at`,
      [clinicId],
    );
    return rows;
  }

  /** Create an analyzer; the key is shown once (to paste in the gateway). */
  async createInstrument(clinicId: string, name: string, protocol: string, port?: number | null, host?: string | null) {
    if (!name?.trim()) throw new BadRequestException('Give a name');
    const key = `lab_${crypto.randomBytes(24).toString('base64url')}`;
    // Default port: the next free one from 5001, so two analyzers never collide on the gateway.
    // Ports are unique across the whole facility (its departments share one gateway PC).
    const [{ next }] = await this.dataSource.query(
      `SELECT GREATEST(5000, COALESCE(MAX(port), 5000)) + 1 AS next FROM lab_instrument
        WHERE clinic_id IN (SELECT f.id FROM clinic f WHERE COALESCE(f.parent_clinic_id, f.id) = (SELECT COALESCE(x.parent_clinic_id, x.id) FROM clinic x WHERE x.id = $1))`,
      [clinicId],
    );
    const [row] = await this.dataSource.query(
      `INSERT INTO lab_instrument (clinic_id, name, protocol, key_hash, port, host) VALUES ($1, $2, $3, $4, $5, $6) RETURNING id, port`,
      [clinicId, name.trim().slice(0, 120), protocol === 'HL7' ? 'HL7' : 'ASTM', sha(key), validPort(port) ?? next, host?.trim().slice(0, 120) || null],
    );
    return { id: row.id, key, port: row.port };
  }

  /** Analyzer list the paired gateway pulls (authenticated with its gateway secret). */
  /**
   * One gateway PC per site: a gateway paired to a facility also serves the analyzers of its
   * departments (and a department's gateway those of its facility). Each analyzer listens on its
   * own port, and its results are tied to its own lab by the instrument id.
   */
  async gatewayInstruments(clinicId: string) {
    return this.dataSource.query(
      `SELECT i.id, i.name, i.protocol, i.port, i.host, i.clinic_id AS "clinicId"
         FROM lab_instrument i
        WHERE i.active AND i.clinic_id IN (SELECT f.id FROM clinic f WHERE COALESCE(f.parent_clinic_id, f.id) = (SELECT COALESCE(x.parent_clinic_id, x.id) FROM clinic x WHERE x.id = $1))
        ORDER BY i.created_at`,
      [clinicId],
    );
  }

  async updateInstrument(
    clinicId: string,
    id: string,
    dto: { active?: boolean; port?: number | null; host?: string | null; codes?: Array<{ code: string; testId: string; factor?: number }> },
  ) {
    const [i] = await this.dataSource.query(`SELECT id FROM lab_instrument WHERE id = $1 AND clinic_id = $2`, [id, clinicId]);
    if (!i) throw new NotFoundException('Analyzer not found');
    if (dto.active !== undefined) await this.dataSource.query(`UPDATE lab_instrument SET active = $2 WHERE id = $1`, [id, !!dto.active]);
    if (dto.port !== undefined) await this.dataSource.query(`UPDATE lab_instrument SET port = $2 WHERE id = $1`, [id, validPort(dto.port)]);
    if (dto.host !== undefined) await this.dataSource.query(`UPDATE lab_instrument SET host = $2 WHERE id = $1`, [id, dto.host?.trim().slice(0, 120) || null]);
    if (dto.codes) {
      await this.dataSource.transaction(async (m) => {
        await m.query(`DELETE FROM lab_instrument_code WHERE instrument_id = $1`, [id]);
        for (const c of dto.codes!) {
          if (!c.code?.trim() || !c.testId) continue;
          await m.query(
            `INSERT INTO lab_instrument_code (instrument_id, instrument_code, test_id, factor) VALUES ($1, $2, $3, $4) ON CONFLICT DO NOTHING`,
            [id, c.code.trim().slice(0, 40), c.testId, c.factor && c.factor > 0 ? c.factor : 1],
          );
        }
      });
    }
    return { ok: true };
  }

  async deleteInstrument(clinicId: string, id: string) {
    await this.dataSource.query(`DELETE FROM lab_instrument WHERE id = $1 AND clinic_id = $2`, [id, clinicId]);
    return { ok: true };
  }

  /**
   * Results pushed by the gateway for an analyzer (x-lab-instrument-key).
   * Each value is matched by tube barcode + analyzer test code and lands as
   * an entered (not validated) result: a technician still validates it.
   */
  async ingest(key: string, results: Array<{ barcode: string; code: string; value: string | number; at?: string }>) {
    if (!key) throw new UnauthorizedException('Missing analyzer key');
    const [inst] = await this.dataSource.query(`SELECT id, clinic_id, active FROM lab_instrument WHERE key_hash = $1`, [sha(key)]);
    return this.ingestFor(inst, results);
  }

  /** Same, pushed by the facility's paired gateway (its secret is checked by the caller). */
  async ingestFromGateway(clinicId: string, instrumentId: string, results: Array<{ barcode: string; code: string; value: string | number; at?: string }>) {
    const [inst] = await this.dataSource.query(
      `SELECT id, clinic_id, active FROM lab_instrument
        WHERE id = $1 AND clinic_id IN (SELECT f.id FROM clinic f WHERE COALESCE(f.parent_clinic_id, f.id) = (SELECT COALESCE(x.parent_clinic_id, x.id) FROM clinic x WHERE x.id = $2))`,
      [instrumentId, clinicId],
    );
    return this.ingestFor(inst, results);
  }

  private async ingestFor(inst: any, results: Array<{ barcode: string; code: string; value: string | number; at?: string }>) {
    if (!inst || !inst.active) throw new UnauthorizedException('Unknown analyzer');
    const codes: Array<{ instrument_code: string; test_id: string; factor: number }> = await this.dataSource.query(
      `SELECT instrument_code, test_id, factor::float FROM lab_instrument_code WHERE instrument_id = $1`,
      [inst.id],
    );
    const byCode = new Map(codes.map((c) => [c.instrument_code, c]));
    const accepted: string[] = [];
    const skipped: Array<{ barcode: string; code: string; reason: string }> = [];
    const perOrder = new Map<string, Array<{ itemId: string; value: string | number }>>();
    for (const r of results ?? []) {
      const map = byCode.get(String(r.code ?? '').trim());
      if (!map) {
        skipped.push({ barcode: r.barcode, code: r.code, reason: 'UNMAPPED_CODE' });
        continue;
      }
      const [item] = await this.dataSource.query(
        `SELECT i.id, i.order_id, i.status FROM lab_order_item i JOIN lab_specimen s ON s.id = i.specimen_id
          WHERE s.clinic_id = $1 AND s.barcode = $2 AND i.test_id = $3 LIMIT 1`,
        [inst.clinic_id, String(r.barcode ?? '').trim().toUpperCase(), map.test_id],
      );
      if (!item) {
        skipped.push({ barcode: r.barcode, code: r.code, reason: 'NO_MATCHING_TEST' });
        continue;
      }
      if (!['COLLECTED', 'IN_ANALYSIS'].includes(item.status)) {
        skipped.push({ barcode: r.barcode, code: r.code, reason: `STATUS_${item.status}` });
        continue;
      }
      const n = Number(String(r.value).replace(',', '.'));
      const value = Number.isFinite(n) ? Math.round(n * map.factor * 10000) / 10000 : r.value;
      perOrder.set(item.order_id, [...(perOrder.get(item.order_id) ?? []), { itemId: item.id, value }]);
    }
    for (const [orderId, values] of perOrder) {
      try {
        await this.orders.saveResults({ clinicId: inst.clinic_id, branchId: null }, orderId, inst.id, values);
        accepted.push(...values.map((v) => v.itemId));
      } catch (e: any) {
        values.forEach((v) => skipped.push({ barcode: '', code: v.itemId, reason: e?.message ?? 'ERROR' }));
      }
    }
    await this.dataSource.query(
      `UPDATE lab_instrument SET last_seen_at = now(), last_error = $2 WHERE id = $1`,
      [inst.id, skipped.length ? `${skipped.length} value(s) skipped` : null],
    );
    this.logger.log(`Analyzer ${inst.id}: ${accepted.length} result(s) accepted, ${skipped.length} skipped`);
    return { accepted: accepted.length, skipped };
  }
}

/** A TCP port the gateway may listen on (unprivileged range), else null. */
function validPort(p: any): number | null {
  const n = Number(p);
  return Number.isInteger(n) && n >= 1024 && n <= 65535 ? n : null;
}
