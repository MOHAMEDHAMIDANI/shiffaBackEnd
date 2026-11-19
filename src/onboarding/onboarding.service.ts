import { BadRequestException, Injectable, Logger } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { DataSource, Repository } from 'typeorm';
import { OnboardingPrefsEntity, OnboardingTourProgressEntity } from './entity/onboarding_tour_progress.entity';

export const ONBOARDING_PORTALS = ['clinic', 'doctor', 'staff', 'pharmacy', 'radiology', 'lab', 'patient'] as const;
export type OnboardingPortal = (typeof ONBOARDING_PORTALS)[number];

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const TOUR_ID_RE = /^[a-z0-9_.-]{1,80}$/i;

/**
 * Onboarding v2.
 *
 *  - tours: which page tours the user completed / dismissed (per portal and facility)
 *  - facts: what already exists in the facility (branches, doctors, availability…)
 *    so the "Getting started" checklist ticks chapters the user already did by
 *    hand and keeps a logical order (no appointments before a doctor exists).
 *  - prefs: auto-offer page tours, closed checklists.
 */
@Injectable()
export class OnboardingService {
  private readonly logger = new Logger(OnboardingService.name);

  constructor(
    @InjectRepository(OnboardingTourProgressEntity)
    private readonly progressRepo: Repository<OnboardingTourProgressEntity>,
    @InjectRepository(OnboardingPrefsEntity)
    private readonly prefsRepo: Repository<OnboardingPrefsEntity>,
    private readonly dataSource: DataSource,
  ) {}

  private portalOf(p?: string): OnboardingPortal {
    if (!p || !(ONBOARDING_PORTALS as readonly string[]).includes(p)) throw new BadRequestException('Unknown portal');
    return p as OnboardingPortal;
  }

  /** The facility only counts if the caller works there (owner, staff or doctor). */
  private async facilityKey(userId: string, facilityId?: string | null): Promise<string> {
    if (!facilityId || !UUID_RE.test(facilityId)) return '';
    const ok = await this.dataSource
      .query(
        `SELECT 1 FROM clinic_staff WHERE user_id = $1 AND clinic_id = $2 AND status = 'ACTIVE'
         UNION SELECT 1 FROM facility_ownership WHERE user_id = $1 AND clinic_id = $2
         UNION SELECT 1 FROM clinic c JOIN clinic_owner o ON o.id = c.owner_id WHERE o.user_id = $1 AND c.id = $2
         UNION SELECT 1 FROM doctor d JOIN doctor_branch_associations a ON a.doctor_id = d.id
               JOIN clinic_branch b ON b.id = a.branch_id
               WHERE d.user_id = $1 AND b.clinic_id = $2
         LIMIT 1`,
        [userId, facilityId],
      )
      .catch(() => []);
    return ok.length ? facilityId : '';
  }

  async getState(userId: string, portalRaw: string, facilityId?: string) {
    const portal = this.portalOf(portalRaw);
    const facility = await this.facilityKey(userId, facilityId);
    const [rows, prefs, facts] = await Promise.all([
      this.progressRepo.find({ where: { userId, portal, facilityKey: facility } }),
      this.getPrefs(userId),
      this.facts(userId, portal, facility),
    ]);
    const tours: Record<string, 'COMPLETED' | 'DISMISSED'> = {};
    for (const r of rows) tours[r.tourId] = r.status;
    return {
      portal,
      facilityId: facility || null,
      tours,
      facts,
      prefs: { autoOffer: prefs.autoOffer, checklistDismissed: prefs.checklistDismissed.includes(portal) },
    };
  }

  async setTour(userId: string, portalRaw: string, facilityId: string | undefined, tourId: string, status: 'COMPLETED' | 'DISMISSED') {
    const portal = this.portalOf(portalRaw);
    if (!TOUR_ID_RE.test(tourId || '')) throw new BadRequestException('Invalid tour');
    const facility = await this.facilityKey(userId, facilityId);
    const existing = await this.progressRepo.findOne({ where: { userId, portal, facilityKey: facility, tourId } });
    // A completed tour stays completed (dismissing it later does not undo it).
    if (existing) {
      if (existing.status !== 'COMPLETED') await this.progressRepo.update(existing.id, { status });
    } else {
      try {
        await this.progressRepo.save(this.progressRepo.create({ userId, portal, facilityKey: facility, tourId, status }));
      } catch (e: any) {
        if (e?.code !== '23505') throw e;
      }
    }
    return { tourId, status };
  }

  async reset(userId: string, portalRaw: string, facilityId?: string) {
    const portal = this.portalOf(portalRaw);
    const facility = await this.facilityKey(userId, facilityId);
    await this.progressRepo.delete({ userId, portal, facilityKey: facility });
    const prefs = await this.getPrefs(userId);
    if (prefs.checklistDismissed.includes(portal)) {
      prefs.checklistDismissed = prefs.checklistDismissed.filter((p) => p !== portal);
      await this.prefsRepo.save(prefs);
    }
    return { reset: true };
  }

  async getPrefs(userId: string): Promise<OnboardingPrefsEntity> {
    const found = await this.prefsRepo.findOne({ where: { userId } });
    if (found) return { ...found, checklistDismissed: found.checklistDismissed || [] };
    return { userId, autoOffer: true, checklistDismissed: [] } as OnboardingPrefsEntity;
  }

  async updatePrefs(userId: string, patch: { autoOffer?: boolean; checklistDismissed?: { portal: string; value: boolean } }) {
    let prefs = await this.prefsRepo.findOne({ where: { userId } });
    if (!prefs) prefs = this.prefsRepo.create({ userId, autoOffer: true, checklistDismissed: [] });
    if (typeof patch.autoOffer === 'boolean') prefs.autoOffer = patch.autoOffer;
    if (patch.checklistDismissed) {
      const portal = this.portalOf(patch.checklistDismissed.portal);
      const set = new Set(prefs.checklistDismissed || []);
      if (patch.checklistDismissed.value) set.add(portal);
      else set.delete(portal);
      prefs.checklistDismissed = [...set];
    }
    const saved = await this.prefsRepo.save(prefs);
    return { autoOffer: saved.autoOffer, checklistDismissed: saved.checklistDismissed };
  }

  // ── facts ────────────────────────────────────────────────────────────

  /** COUNT with fallbacks (column naming differs between older and newer tables); never throws. */
  private async count(sqls: string[], params: any[]): Promise<number> {
    for (const sql of sqls) {
      try {
        const rows = await this.dataSource.query(sql, params);
        return Number(rows?.[0]?.n ?? 0);
      } catch {
        /* try the next variant */
      }
    }
    return 0;
  }

  private async facts(userId: string, portal: OnboardingPortal, facility: string): Promise<Record<string, number>> {
    const f: Record<string, number> = {};
    const doctorRows = await this.dataSource.query('SELECT id FROM doctor WHERE user_id = $1 LIMIT 1', [userId]).catch(() => []);
    const doctorId: string | null = doctorRows?.[0]?.id ?? null;

    // Facilities the user owns (the very first chapter of every owner portal).
    f.facilities = await this.count(
      [
        `SELECT COUNT(DISTINCT c.id) AS n FROM clinic c
         LEFT JOIN clinic_owner o ON o.id = c.owner_id
         LEFT JOIN facility_ownership fo ON fo.clinic_id = c.id
         WHERE o.user_id = $1 OR fo.user_id = $1`,
      ],
      [userId],
    );

    if (facility) {
      const B = `(SELECT id FROM clinic_branch WHERE clinic_id = $1)`;
      const [branches, doctors, availability, staff, patients, appointments, queues, invoices, products, sales, exams, catalog, orders] =
        await Promise.all([
          this.count([`SELECT COUNT(*) AS n FROM clinic_branch WHERE clinic_id = $1`], [facility]),
          this.count([`SELECT COUNT(DISTINCT doctor_id) AS n FROM doctor_branch_associations WHERE branch_id IN ${B} AND "isActive" = true`], [facility]),
          this.count([`SELECT COUNT(*) AS n FROM doctor_availability WHERE branch_id IN ${B}`], [facility]),
          this.count([`SELECT COUNT(*) AS n FROM clinic_staff WHERE clinic_id = $1 AND status = 'ACTIVE'`], [facility]),
          this.count([`SELECT COUNT(DISTINCT patient_id) AS n FROM patient_clinic WHERE branch_id IN ${B}`], [facility]),
          this.count([`SELECT COUNT(*) AS n FROM appointment WHERE clinic_id = $1`], [facility]),
          this.count([`SELECT COUNT(*) AS n FROM queue_session WHERE clinic_id = $1`], [facility]),
          this.count([`SELECT COUNT(*) AS n FROM billing_invoice WHERE clinic_id = $1`], [facility]),
          this.count([`SELECT COUNT(*) AS n FROM pharmacy_product WHERE clinic_id = $1`], [facility]),
          this.count([`SELECT COUNT(*) AS n FROM pharmacy_sale WHERE clinic_id = $1`], [facility]),
          this.count([`SELECT COUNT(*) AS n FROM radiology_exam WHERE clinic_id = $1`], [facility]),
          this.count([`SELECT COUNT(*) AS n FROM clinic_catalog_item WHERE "clinicId" = $1`], [facility]),
          this.count([`SELECT COUNT(*) AS n FROM ancillary_order WHERE destination_clinic_id = $1`], [facility]),
        ]);
      Object.assign(f, { branches, doctors, availability, staff, patients, appointments, queues, invoices, products, sales, exams, catalog, orders });
    }

    if (doctorId) {
      const [myAvailability, myPatients, myAppointments, myQueues, myVisits] = await Promise.all([
        this.count([`SELECT COUNT(*) AS n FROM doctor_availability WHERE doctor_id = $1`], [doctorId]),
        this.count([`SELECT COUNT(*) AS n FROM patient_doctor WHERE doctor_id = $1`], [doctorId]),
        this.count([`SELECT COUNT(*) AS n FROM appointment WHERE doctor_id = $1`], [doctorId]),
        this.count([`SELECT COUNT(*) AS n FROM queue_session WHERE doctor_id = $1`], [doctorId]),
        this.count([`SELECT COUNT(*) AS n FROM visit WHERE doctor_id = $1`], [doctorId]),
      ]);
      Object.assign(f, { myAvailability, myPatients, myAppointments, myQueues, myVisits });
    }

    if (portal === 'patient') {
      const [myBookings, myTickets, myClinics, myChats] = await Promise.all([
        this.count([`SELECT COUNT(*) AS n FROM appointment WHERE user_id = $1`], [userId]),
        this.count([`SELECT COUNT(*) AS n FROM queue_ticket WHERE user_id = $1`], [userId]),
        this.count(
          [`SELECT COUNT(*) AS n FROM patient_clinic pc JOIN patient p ON p.id = pc.patient_id WHERE p.user_id = $1`],
          [userId],
        ),
        this.count([`SELECT COUNT(*) AS n FROM conversation_participant WHERE "participantId" = $1`], [userId]),
      ]);
      Object.assign(f, { myBookings, myTickets, myClinics, myChats });
    }
    return f;
  }
}
