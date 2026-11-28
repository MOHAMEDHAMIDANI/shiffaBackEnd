import { BadRequestException, ForbiddenException, Injectable, Logger, NotFoundException } from '@nestjs/common';
import { EventEmitter2, OnEvent } from '@nestjs/event-emitter';
import { DataSource } from 'typeorm';
import { ancillary_order_type, destination_mode } from 'src/common/enum/all.enum';
import { haversineKm } from 'src/pharmacy/matching/matching-math';
import { AvailabilityService } from 'src/working_hours/availability.service';
import { OrdersService } from 'src/orders/orders.service';
import { RadiologyBookingService } from 'src/radiology_booking/radiology-booking.service';
import { patientNotificationRecipients } from 'src/patient/patient-recipients';
import { normalizeTestName } from 'src/lab/lab-rules';

/** Orders the patient still has to take somewhere (paper, no facility chosen yet). */
const PLACEABLE_MODES = [destination_mode.PATIENT, destination_mode.EXTERNAL, destination_mode.PAPER_REFERRAL];
const MOVABLE_MODES = [...PLACEABLE_MODES, destination_mode.SHIFFA_LAB, destination_mode.SHIFFA_RADIOLOGY] as string[];
const DEFAULT_RADIUS_KM = 20;
const MAX_RADIUS_KM = 60;

export interface PlaceOrigin {
  lat?: number | null;
  lng?: number | null;
  radiusKm?: number | null;
}

/**
 * "Where can I do this?" for a lab / imaging order a doctor gave on paper: nearby labs that
 * run every requested test (with the total price), imaging centers that do the exam (price,
 * next free time), then the patient sends it / books it — like the pharmacy popup.
 */
@Injectable()
export class OrderPlaceService {
  private readonly logger = new Logger(OrderPlaceService.name);

  constructor(
    private readonly dataSource: DataSource,
    private readonly orders: OrdersService,
    private readonly radiology: RadiologyBookingService,
    private readonly availability: AvailabilityService,
    private readonly events: EventEmitter2,
  ) {}

  // ─── Prompts ───────────────────────────────────────────────────────────────

  /** A new paper lab / imaging order: offer the patient (and family) to place it. */
  @OnEvent('order.paper-created', { async: true })
  async onOrderCreated(e: { orderId: string }) {
    try {
      const [o] = await this.dataSource.query(
        `SELECT id, type, patient_id, destination_mode::text AS mode FROM ancillary_order WHERE id = $1`,
        [e.orderId],
      );
      if (!o || !['LAB', 'RADIOLOGY'].includes(o.type) || !PLACEABLE_MODES.includes(o.mode)) return;
      for (const userId of await patientNotificationRecipients(this.dataSource, o.patient_id)) {
        await this.dataSource.query(
          `INSERT INTO order_place_prompt (order_id, user_id) VALUES ($1, $2) ON CONFLICT DO NOTHING`,
          [o.id, userId],
        );
      }
    } catch (err: any) {
      this.logger.warn(`place prompt for ${e.orderId}: ${err?.message}`);
    }
  }

  /** Pending prompts of the patient being viewed (self or family member). */
  async prompts(userId: string, patientId: string) {
    const rows = await this.dataSource.query(
      `SELECT pp.id, o.id AS "orderId", o.type, o.accession_number AS "accessionNumber", o.created_at AS "createdAt",
              o.status::text AS status, o.destination_mode::text AS mode,
              u."firstName" AS "doctorFirstName", u."lastName" AS "doctorLastName",
              ld."requestedTests" AS "requestedTests", rd.modality::text AS modality, rd.body_region AS "bodyRegion"
         FROM order_place_prompt pp
         JOIN ancillary_order o ON o.id = pp.order_id
         LEFT JOIN "user" u ON u.id = o.requester_id
         LEFT JOIN lab_order_detail ld ON ld.order_id = o.id
         LEFT JOIN radiology_order_detail rd ON rd.order_id = o.id
        WHERE pp.user_id = $1 AND pp.status = 'PENDING' AND o.patient_id = $2
          AND o.status::text IN ('SUBMITTED', 'SCHEDULED') AND o.destination_mode::text = ANY($3)
          AND o.created_at > now() - interval '90 days'
        ORDER BY o.created_at DESC
        LIMIT 5`,
      [userId, patientId, PLACEABLE_MODES],
    );
    return rows.map((r: any) => ({
      id: r.id,
      orderId: r.orderId,
      type: r.type,
      accessionNumber: r.accessionNumber,
      createdAt: r.createdAt,
      doctor: [r.doctorFirstName, r.doctorLastName].filter(Boolean).join(' ') || null,
      tests: (r.requestedTests ?? []).map((t: any) => t?.testName ?? t?.name ?? String(t)).filter(Boolean),
      modality: r.modality,
      bodyRegion: r.bodyRegion,
    }));
  }

  async resolvePrompt(userId: string, orderId: string, status: 'ACTED' | 'DISMISSED') {
    await this.dataSource.query(
      `UPDATE order_place_prompt SET status = $3, resolved_at = now() WHERE order_id = $1 AND user_id = $2 AND status = 'PENDING'`,
      [orderId, userId, status],
    );
    return { ok: true };
  }

  // ─── Matching ──────────────────────────────────────────────────────────────

  /** The patient's own order (or a family member's), still placeable. */
  private async ownOrder(orderId: string, patientId: string) {
    const [o] = await this.dataSource.query(
      `SELECT o.id, o.type, o.patient_id AS "patientId", o.status::text AS status, o.destination_mode::text AS mode,
              o.destination_clinic_id AS "destinationClinicId",
              ld."requestedTests" AS "requestedTests", rd.modality::text AS modality, rd.body_region AS "bodyRegion"
         FROM ancillary_order o
         LEFT JOIN lab_order_detail ld ON ld.order_id = o.id
         LEFT JOIN radiology_order_detail rd ON rd.order_id = o.id
        WHERE o.id = $1`,
      [orderId],
    );
    if (!o || o.patientId !== patientId) throw new NotFoundException('Request not found');
    return o;
  }

  private async origin(patientId: string, q: PlaceOrigin) {
    let lat = Number(q.lat);
    let lng = Number(q.lng);
    if (!Number.isFinite(lat) || !Number.isFinite(lng) || (lat === 0 && lng === 0)) {
      const [p] = await this.dataSource.query(`SELECT latitude, longitude FROM patient WHERE id = $1`, [patientId]);
      lat = Number(p?.latitude);
      lng = Number(p?.longitude);
    }
    if (!Number.isFinite(lat) || !Number.isFinite(lng) || (lat === 0 && lng === 0)) return null;
    const radiusKm = Math.min(MAX_RADIUS_KM, Math.max(2, Number(q.radiusKm) || DEFAULT_RADIUS_KM));
    return { lat, lng, radiusKm };
  }

  /** Branches of a facility type around a point: nearest branch per facility. */
  private async nearbyFacilities(type: 'LABORATORY' | 'RADIOLOGY', o: { lat: number; lng: number; radiusKm: number }) {
    const dLat = o.radiusKm / 111;
    const dLng = o.radiusKm / (111 * Math.max(0.2, Math.cos((o.lat * Math.PI) / 180)));
    const rows: any[] = await this.dataSource.query(
      `SELECT c.id AS "clinicId", c.name, c.subdomain, b.id AS "branchId", b.address, b.commune, b.wilaya,
              b.latitude, b.longitude, b."phoneNumber" AS phone
         FROM clinic c JOIN clinic_branch b ON b.clinic_id = c.id
        WHERE c.facility_type::text = $1 AND c."isActive" AND COALESCE(c.status::text, 'ACTIVE') = 'ACTIVE' AND COALESCE(b."isActive", true)
          AND b.latitude BETWEEN $2 AND $3 AND b.longitude BETWEEN $4 AND $5`,
      [type, o.lat - dLat, o.lat + dLat, o.lng - dLng, o.lng + dLng],
    );
    const best = new Map<string, any>();
    for (const r of rows) {
      const distanceKm = Math.round(haversineKm(o, { lat: Number(r.latitude), lng: Number(r.longitude) }) * 10) / 10;
      if (distanceKm > o.radiusKm) continue;
      const cur = best.get(r.clinicId);
      if (!cur || distanceKm < cur.distanceKm) best.set(r.clinicId, { ...r, distanceKm });
    }
    const list = [...best.values()].sort((a, b) => a.distanceKm - b.distanceKm).slice(0, 30);
    const today = new Date().toISOString().slice(0, 10);
    const closed = await this.availability
      .closedFacilities(list.map((x) => x.clinicId), today)
      .catch(() => new Map<string, any>());
    return list.filter((x) => !(closed as any).has?.(x.clinicId));
  }

  /** Labs around the patient that run the requested tests, with the total price. */
  async matchLabs(orderId: string, patientId: string, q: PlaceOrigin) {
    const order = await this.ownOrder(orderId, patientId);
    if (order.type !== ancillary_order_type.LAB) throw new BadRequestException('Not a lab request');
    const o = await this.origin(patientId, q);
    if (!o) return { locationRequired: true, full: [], partial: [] };
    const requested: Array<{ code: string | null; name: string }> = (order.requestedTests ?? [])
      .map((t: any) => ({ code: (t?.code ?? t?.testCode ?? null) || null, name: String(t?.testName ?? t?.name ?? t ?? '') }))
      .filter((t: any) => t.code || t.name.trim());
    const labs = await this.nearbyFacilities('LABORATORY', o);
    if (!labs.length || !requested.length) return { origin: o, requested, full: [], partial: [] };

    const offers: any[] = await this.dataSource.query(
      `SELECT ci.clinic_id AS "clinicId", ci.price::float AS price,
              COALESCE(p.code, t.code) AS code, COALESCE(p.name_fr, t.name_fr) AS name,
              COALESCE(p.synonyms, t.synonyms) AS synonyms
         FROM lab_catalog_item ci
         LEFT JOIN lab_panel p ON p.id = ci.panel_id
         LEFT JOIN lab_test t ON t.id = ci.test_id
        WHERE ci.active AND ci.clinic_id = ANY($1)`,
      [labs.map((l) => l.clinicId)],
    );
    const results = labs.map((lab) => {
      const mine = offers.filter((x) => x.clinicId === lab.clinicId);
      const covered: string[] = [];
      const missing: string[] = [];
      let total = 0;
      for (const r of requested) {
        const key = normalizeTestName(r.name);
        const hit =
          (r.code && mine.find((x) => x.code === r.code)) ||
          mine.find((x) => normalizeTestName(x.name) === key || (x.synonyms ?? []).some((s: string) => normalizeTestName(s) === key));
        if (hit) {
          covered.push(r.name || hit.name);
          total += Number(hit.price) || 0;
        } else missing.push(r.name || r.code!);
      }
      return { ...lab, covered, missing, total: Math.round(total * 100) / 100 };
    });
    const full = results.filter((r) => !r.missing.length).sort((a, b) => a.distanceKm - b.distanceKm || a.total - b.total);
    const partial = results
      .filter((r) => r.missing.length && r.covered.length)
      .sort((a, b) => b.covered.length - a.covered.length || a.distanceKm - b.distanceKm)
      .slice(0, 10);
    return { origin: o, requested, full, partial };
  }

  /** Imaging centers around the patient that do the exam: price and next free time. */
  async matchCenters(orderId: string, patientId: string, q: PlaceOrigin) {
    const order = await this.ownOrder(orderId, patientId);
    if (order.type !== ancillary_order_type.RADIOLOGY) throw new BadRequestException('Not an imaging request');
    const o = await this.origin(patientId, q);
    if (!o) return { locationRequired: true, centers: [] };
    const centers = await this.nearbyFacilities('RADIOLOGY', o);
    if (!centers.length) return { origin: o, centers: [] };
    const exams: any[] = await this.dataSource.query(
      `SELECT id, clinic_id AS "clinicId", name, body_region AS "bodyRegion", price::float AS price, duration_min AS "durationMin",
              preparation_text AS "preparationText", online_bookable AS "onlineBookable"
         FROM radiology_exam WHERE is_active AND clinic_id = ANY($1) AND modality::text = $2`,
      [centers.map((c) => c.clinicId), order.modality],
    );
    const region = String(order.bodyRegion ?? '').toLowerCase().trim();
    const out: any[] = [];
    for (const c of centers.slice(0, 12)) {
      const mine = exams.filter((e) => e.clinicId === c.clinicId);
      if (!mine.length) continue;
      // The exam that best fits the doctor's body region, else the first of that modality.
      const exam =
        (region && mine.find((e) => String(e.bodyRegion ?? e.name).toLowerCase().includes(region))) ||
        (region && mine.find((e) => region.includes(String(e.bodyRegion ?? '').toLowerCase()) && e.bodyRegion)) ||
        mine[0];
      out.push({ ...c, exam, nextSlot: exam.onlineBookable ? await this.nextSlot(c.clinicId, exam.id) : null });
    }
    return { origin: o, centers: out.sort((a, b) => a.distanceKm - b.distanceKm) };
  }

  private async nextSlot(clinicId: string, examId: string) {
    const d = new Date();
    for (let i = 0; i < 14; i++) {
      const day = new Date(d.getFullYear(), d.getMonth(), d.getDate() + i);
      const iso = `${day.getFullYear()}-${String(day.getMonth() + 1).padStart(2, '0')}-${String(day.getDate()).padStart(2, '0')}`;
      const slots = await this.radiology.getSlots(clinicId, examId, iso).catch(() => []);
      if (slots.length) return slots[0];
    }
    return null;
  }

  // ─── Send / book ───────────────────────────────────────────────────────────

  /**
   * The patient (or a family member with BOOK) chooses where: a lab receives the request
   * in its inbox; an imaging center too, booked at once when a time is given.
   */
  async place(
    orderId: string,
    actor: { userId: string; patientId: string },
    dto: { clinicId: string; branchId?: string | null; examId?: string | null; slotStart?: string | null },
  ) {
    const order = await this.ownOrder(orderId, actor.patientId);
    if (!MOVABLE_MODES.includes(order.mode)) throw new ForbiddenException('This request is already handled by a facility');
    if (!['SUBMITTED', 'SCHEDULED'].includes(order.status)) {
      throw new BadRequestException('A facility has already started this request');
    }
    const [facility] = await this.dataSource.query(
      `SELECT c.id, c.facility_type::text AS type,
              (SELECT b.id FROM clinic_branch b WHERE b.clinic_id = c.id AND (b.id = $2 OR $2::uuid IS NULL)
                ORDER BY b."isMainBranch" DESC LIMIT 1) AS "branchId"
         FROM clinic c WHERE c.id = $1`,
      [dto.clinicId, dto.branchId ?? null],
    );
    if (!facility) throw new NotFoundException('Facility not found');
    await this.availability.assertOpen({ clinicId: facility.id, branchId: facility.branchId }, new Date().toISOString().slice(0, 10));

    if (order.type === ancillary_order_type.LAB) {
      if (facility.type !== 'LABORATORY') throw new BadRequestException('Choose a laboratory');
      const previous = order.destinationClinicId;
      await this.dataSource.query(
        `UPDATE ancillary_order SET destination_clinic_id = $2, destination_branch_id = $3, destination_mode = 'SHIFFA_LAB',
                status = 'SUBMITTED', scheduled_for = NULL, updated_at = now()
          WHERE id = $1`,
        [order.id, facility.id, facility.branchId],
      );
      await this.dataSource.query(
        `INSERT INTO patient_clinic (patient_id, branch_id) SELECT $1, $2 WHERE $2::uuid IS NOT NULL
            AND NOT EXISTS (SELECT 1 FROM patient_clinic WHERE patient_id = $1 AND branch_id = $2)`,
        [order.patientId, facility.branchId],
      );
      this.events.emit('order.transferred', { orderId: order.id, toClinicId: facility.id, fromClinicId: previous, byPatient: true });
    } else {
      if (facility.type !== 'RADIOLOGY') throw new BadRequestException('Choose an imaging center');
      await this.orders.takeOverRadiologyRequest(order.id, facility.id, actor.userId);
      if (dto.examId && dto.slotStart) {
        await this.radiology.book(
          facility.id,
          { examId: dto.examId, slotStart: dto.slotStart, orderId: order.id } as any,
          { userId: actor.userId, patientId: actor.patientId, online: true },
        );
      }
    }
    await this.dataSource.query(
      `UPDATE order_place_prompt SET status = 'ACTED', resolved_at = now() WHERE order_id = $1 AND status = 'PENDING'`,
      [order.id],
    );
    return { ok: true, facilityId: facility.id, type: order.type };
  }
}
