import { BadRequestException, ForbiddenException, Injectable, Logger, NotFoundException, OnModuleInit } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { DataSource, In, IsNull, Repository } from 'typeorm';
import { EventEmitter2, OnEvent } from '@nestjs/event-emitter';
import * as crypto from 'crypto';
import { PatientEntity } from 'src/patient/entity/patient.entity';
import { VitalsLogEntity } from 'src/vitals/entity/vitals_log.entity';
import { MedicalRecordEntity } from 'src/medical_record/entity/medical_record.entity';
import { PatientAccessService } from 'src/patient/patient-access.service';
import { MedicalDocumentService } from 'src/medical_document/medical_document.service';
import { Readable } from 'stream';
import { patientNotificationRecipients } from 'src/patient/patient-recipients';
import { notification_category, NotificationChannel } from 'src/common/enum/all.enum';
import {
  BookletSource,
  ConditionKind,
  GrowthMeasurementEntity,
  PatientConditionEntity,
  PatientImmunizationEntity,
  PatientScreeningEntity,
  PregnancyEntity,
  ScreeningRuleEntity,
  VaccineEntity,
  VaccineScheduleDoseEntity,
} from './booklet.entity';
import { queryRows } from 'src/common/utils/query-rows';
import { DZ_PEV, SCREENINGS, VACCINES } from './seed/booklet.data';
import {
  ageYears,
  applicableScreenings,
  daysBetween,
  expectedDelivery,
  iso,
  Lms,
  nextScreening,
  PERCENTILE_Z,
  percentileOfZ,
  pregnancyWeeks,
  toDay,
  vaccinationPlan,
  valueAtZ,
  zScore,
} from './booklet-rules';

const toPlanDose = (d: VaccineScheduleDoseEntity) => ({
  id: d.id,
  code: d.code,
  vaccineId: d.vaccineId,
  label: d.doseLabel,
  ageDays: d.ageDays,
  ageMaxDays: d.ageMaxDays,
  sex: d.sex,
  context: d.context,
  repeatEveryDays: d.repeatEveryDays,
});
const sha = (v: string) => crypto.createHash('sha256').update(v).digest('hex');
const KINDS: ConditionKind[] = ['CHRONIC', 'ALLERGY', 'ANTECEDENT_MEDICAL', 'ANTECEDENT_SURGICAL', 'FAMILY_HISTORY'];
const GROWTH_INDICATORS = { weight: 'wfa', height: 'lhfa', head: 'hcfa' } as const;

/** Who writes: the patient / family (declared) or a doctor (verified). */
export interface BookletActor {
  userId: string;
  verified: boolean;
  source: BookletSource;
  doctorId?: string | null;
  facilityId?: string | null;
}

/**
 * Carnet de santé (phase A2): the person's vaccinations (national calendar),
 * growth, allergies / chronic diseases / history, screenings, pregnancy and
 * vitals, in one place. The paper booklet stays the reference document: the
 * digital one is its copy (photos of pages, doctor stickers, QR share).
 */
@Injectable()
export class BookletService implements OnModuleInit {
  private readonly logger = new Logger(BookletService.name);

  constructor(
    @InjectRepository(VaccineEntity) private readonly vaccines: Repository<VaccineEntity>,
    @InjectRepository(VaccineScheduleDoseEntity) private readonly doses: Repository<VaccineScheduleDoseEntity>,
    @InjectRepository(PatientImmunizationEntity) private readonly immunizations: Repository<PatientImmunizationEntity>,
    @InjectRepository(GrowthMeasurementEntity) private readonly growth: Repository<GrowthMeasurementEntity>,
    @InjectRepository(PatientConditionEntity) private readonly conditions: Repository<PatientConditionEntity>,
    @InjectRepository(ScreeningRuleEntity) private readonly rules: Repository<ScreeningRuleEntity>,
    @InjectRepository(PatientScreeningEntity) private readonly screenings: Repository<PatientScreeningEntity>,
    @InjectRepository(PregnancyEntity) private readonly pregnancies: Repository<PregnancyEntity>,
    @InjectRepository(PatientEntity) private readonly patients: Repository<PatientEntity>,
    @InjectRepository(VitalsLogEntity) private readonly vitals: Repository<VitalsLogEntity>,
    @InjectRepository(MedicalRecordEntity) private readonly records: Repository<MedicalRecordEntity>,
    private readonly access: PatientAccessService,
    private readonly dataSource: DataSource,
    private readonly events: EventEmitter2,
    private readonly documents: MedicalDocumentService,
  ) {}

  // ─── Seed ──────────────────────────────────────────────────────────────────

  async onModuleInit() {
    try {
      let sort = 0;
      for (const v of VACCINES) {
        const row = (await this.vaccines.findOne({ where: { code: v.code } })) ?? this.vaccines.create({ code: v.code });
        Object.assign(row, { nameFr: v.fr, nameEn: v.en, nameAr: v.ar, diseases: v.diseases, isNational: v.national, sort: (sort += 10) });
        await this.vaccines.save(row);
      }
      const byCode = new Map((await this.vaccines.find()).map((v) => [v.code, v.id]));
      for (const d of DZ_PEV) {
        const row =
          (await this.doses.findOne({ where: { scheduleCode: 'DZ_PEV', code: d.code } })) ??
          this.doses.create({ scheduleCode: 'DZ_PEV', code: d.code });
        Object.assign(row, {
          vaccineId: byCode.get(d.vaccine),
          doseLabel: d.label,
          ageDays: d.ageDays,
          ageMaxDays: d.ageMaxDays ?? null,
          sex: d.sex ?? null,
          context: d.context ?? 'CHILD',
          repeatEveryDays: d.repeatEveryDays ?? null,
        });
        await this.doses.save(row);
      }
      sort = 0;
      for (const s of SCREENINGS) {
        const row = (await this.rules.findOne({ where: { code: s.code } })) ?? this.rules.create({ code: s.code });
        Object.assign(row, {
          nameFr: s.fr,
          nameEn: s.en,
          nameAr: s.ar,
          sex: s.sex ?? null,
          ageMinYears: s.ageMin,
          ageMaxYears: s.ageMax ?? null,
          intervalMonths: s.intervalMonths,
          conditionCodes: s.conditionCodes ?? [],
          labTestCodes: s.labTestCodes ?? [],
          sort: (sort += 10),
        });
        await this.rules.save(row);
      }
    } catch (e: any) {
      this.logger.warn(`Booklet seed skipped: ${e?.message}`);
    }
  }

  // ─── Access ────────────────────────────────────────────────────────────────

  /** A doctor (or clinician) of the patient writes verified entries. */
  async doctorActor(user: any, patientId: string): Promise<BookletActor> {
    if (!(await this.access.canClinicalPatient(user, patientId))) {
      throw new ForbiddenException('Only a doctor of this patient can record in the booklet');
    }
    const facilityId = user.activeFacilityId ?? null;
    const doctorId = facilityId ? await this.access.getFacilityDoctorId(user, facilityId) : null;
    const [anyDoctor] = doctorId ? [{ id: doctorId }] : await this.dataSource.query(`SELECT id FROM doctor WHERE user_id = $1 LIMIT 1`, [user.sub]);
    return { userId: user.sub, verified: true, source: 'DOCTOR', doctorId: anyDoctor?.id ?? null, facilityId };
  }

  async assertCanRead(user: any, patientId: string) {
    if (!(await this.access.canReadPatient(user, patientId))) throw new ForbiddenException('No access to this patient');
  }

  /** Patients and families only edit / delete what they declared (not verified). */
  private assertEditable(row: { verified: boolean }, actor: BookletActor) {
    if (row.verified && !actor.verified) throw new ForbiddenException('Recorded by a doctor: ask the doctor to change it');
  }

  // ─── Summary ───────────────────────────────────────────────────────────────

  async summary(patientId: string) {
    // findOne({ where: { id: undefined } }) returns the FIRST patient of the table.
    if (!patientId) throw new NotFoundException('Patient not found');
    const patient = await this.patients.findOne({ where: { id: patientId } });
    if (!patient) throw new NotFoundException('Patient not found');
    await this.importLegacy(patient).catch((e) => this.logger.warn(`legacy import: ${e?.message}`));
    await this.reconcileOnce(patient).catch((e) => this.logger.warn(`condition reconcile: ${e?.message}`));
    const sex = patient.gender === 'MALE' ? 'M' : patient.gender === 'FEMALE' ? 'F' : null;
    const dob = patient.dateOfBirth ? String(patient.dateOfBirth).slice(0, 10) : null;

    const [vaccines, doses, given, growthRows, conds, rules, done, preg, vitals, meds] = await Promise.all([
      this.vaccines.find({ where: { active: true }, order: { sort: 'ASC' } }),
      this.doses.find({ where: { scheduleCode: 'DZ_PEV', active: true } }),
      this.immunizations.find({ where: { patientId, deletedAt: IsNull() }, order: { administeredOn: 'ASC' } }),
      this.growth.find({ where: { patientId, deletedAt: IsNull() }, order: { measuredOn: 'ASC' } }),
      this.conditions.find({ where: { patientId, deletedAt: IsNull() }, order: { createdAt: 'ASC' } }),
      this.rules.find({ where: { active: true }, order: { sort: 'ASC' } }),
      this.screenings.find({ where: { patientId, deletedAt: IsNull() }, order: { doneOn: 'DESC' } }),
      this.pregnancies.find({ where: { patientId }, order: { lmpDate: 'DESC' } }),
      this.vitals.find({ where: { patientId }, order: { loggedAt: 'DESC' }, take: 20 }),
      this.dataSource
        .query(
          `SELECT id, "medicationName" AS name, dosage, unit, frequency, "startDate" AS "startDate", "endDate" AS "endDate"
             FROM medication_reminder WHERE patient_id = $1 AND "isActive" = true ORDER BY "createdAt" DESC LIMIT 50`,
          [patientId],
        )
        .catch(() => []),
    ]);
    const vaccineById = new Map(vaccines.map((v) => [v.id, v]));

    // Vaccinations: calendar + extra doses not in the calendar
    const plan = vaccinationPlan(
      dob,
      sex,
      doses.map(toPlanDose),
      given.map((g) => ({ id: g.id, vaccineId: g.vaccineId, scheduleDoseId: g.scheduleDoseId, administeredOn: String(g.administeredOn), verified: g.verified })),
    );
    const planned = new Set(plan.map((p) => p.givenId).filter(Boolean));
    const vaccineView = (id: string | null) => {
      const v = id ? vaccineById.get(id) : null;
      return v ? { id: v.id, code: v.code, nameFr: v.nameFr, nameEn: v.nameEn, nameAr: v.nameAr } : null;
    };

    // Screenings
    const condCodes = conds.filter((c) => c.status === 'ACTIVE' && c.code).map((c) => c.code as string);
    const labDone: Array<{ code: string; last: string }> = await this.dataSource
      .query(
        `SELECT t.code, max(v.bio_validated_at)::date::text AS last
           FROM lab_result_value v JOIN lab_test t ON t.id = v.test_id
          WHERE v.patient_id = $1 AND v.bio_validated_at IS NOT NULL GROUP BY t.code`,
        [patientId],
      )
      .catch(() => []);
    const labLast = new Map(labDone.map((r) => [r.code, r.last]));
    const screeningView = applicableScreenings(rules, dob, sex, condCodes).map((r) => {
      const rule = rules.find((x) => x.id === r.id)!;
      const own = done.filter((d) => d.ruleId === r.id);
      const fromLab = rule.labTestCodes.map((c) => labLast.get(c)).filter(Boolean) as string[];
      const last = [own[0]?.doneOn ? String(own[0].doneOn) : null, ...fromLab].filter(Boolean).sort().pop() ?? null;
      return {
        ruleId: r.id,
        code: r.code,
        name: rule.nameFr,
        nameEn: rule.nameEn,
        nameAr: rule.nameAr,
        intervalMonths: r.intervalMonths,
        lastDone: last,
        ...nextScreening(last, r.intervalMonths),
        history: own.map((d) => ({ id: d.id, doneOn: d.doneOn, note: d.resultNote, verified: d.verified })),
      };
    });

    const active = preg.find((p) => p.status === 'ACTIVE');
    return {
      patient: {
        id: patient.id,
        firstName: patient.firstName,
        lastName: patient.lastName,
        dateOfBirth: dob,
        gender: patient.gender ?? null,
        bloodType: (patient as any).bloodType ?? null,
        ageYears: ageYears(dob),
      },
      vaccinations: {
        plan: plan.map((p) => ({ ...p, vaccine: vaccineView(p.vaccineId) })),
        others: given
          .filter((g) => !planned.has(g.id))
          .map((g) => ({ ...this.immunizationView(g), vaccine: vaccineView(g.vaccineId) })),
        all: given.map((g) => ({ ...this.immunizationView(g), vaccine: vaccineView(g.vaccineId) })),
        catalog: vaccines.map((v) => ({ id: v.id, code: v.code, nameFr: v.nameFr, nameEn: v.nameEn, nameAr: v.nameAr, isNational: v.isNational })),
      },
      growth: await this.growthView(growthRows, dob, sex),
      conditions: Object.fromEntries(KINDS.map((k) => [k, conds.filter((c) => c.kind === k).map((c) => this.conditionView(c))])),
      screenings: screeningView,
      pregnancy: {
        active: active ? { ...this.pregnancyView(active), ...pregnancyWeeks(String(active.lmpDate)) } : null,
        history: preg.filter((p) => p.status !== 'ACTIVE').map((p) => this.pregnancyView(p)),
      },
      vitals: vitals.map((v) => ({
        id: v.id,
        at: v.loggedAt,
        temperature: v.temperature,
        bloodPressure: v.bloodPressure,
        heartRate: v.heartRate,
        oxygenSaturation: v.oxygenSaturation,
        bloodSugar: v.bloodSugar,
        weight: v.weight,
        abnormal: v.hasAbnormalValues,
      })),
      medications: meds,
      due: {
        vaccines: plan.filter((p) => p.status === 'DUE' || p.status === 'OVERDUE').length,
        screenings: screeningView.filter((s) => s.status === 'DUE').length,
      },
    };
  }

  private immunizationView(g: PatientImmunizationEntity) {
    return {
      id: g.id,
      vaccineId: g.vaccineId,
      scheduleDoseId: g.scheduleDoseId,
      label: g.freeLabel,
      administeredOn: String(g.administeredOn),
      lotNumber: g.lotNumber,
      site: g.site,
      source: g.source,
      verified: g.verified,
      documentId: g.documentId,
      note: g.note,
    };
  }

  private conditionView(c: PatientConditionEntity) {
    return {
      id: c.id,
      kind: c.kind,
      code: c.code,
      label: c.label,
      relative: c.relative,
      onsetDate: c.onsetDate,
      status: c.status,
      severity: c.severity,
      reaction: c.reaction,
      note: c.note,
      source: c.source,
      verified: c.verified,
    };
  }

  private pregnancyView(p: PregnancyEntity) {
    return {
      id: p.id,
      lmpDate: String(p.lmpDate),
      edd: String(p.edd),
      status: p.status,
      gravida: p.gravida,
      para: p.para,
      riskNote: p.riskNote,
      endedOn: p.endedOn,
      outcome: p.outcome,
      verified: p.verified,
    };
  }

  /** Growth points with WHO z-score / percentile when the WHO tables are imported. */
  private async growthView(rows: GrowthMeasurementEntity[], dob: string | null, sex: 'M' | 'F' | null) {
    const points = rows.map((r) => ({
      id: r.id,
      measuredOn: String(r.measuredOn),
      weightKg: r.weightKg !== null ? Number(r.weightKg) : null,
      heightCm: r.heightCm !== null ? Number(r.heightCm) : null,
      headCm: r.headCm !== null ? Number(r.headCm) : null,
      ageDays: dob ? daysBetween(toDay(dob), toDay(String(r.measuredOn))) : null,
      verified: r.verified,
      source: r.source,
      percentiles: {} as Record<string, number | null>,
    }));
    const [{ n }] = await this.dataSource.query(`SELECT count(*)::int AS n FROM who_growth_lms`).catch(() => [{ n: 0 }]);
    const whoAvailable = n > 0 && !!dob && !!sex;
    let curves: Record<string, Array<{ ageDays: number } & Record<string, number>>> = {};
    if (whoAvailable) {
      const maxAge = Math.min(1856, Math.max(730, ...points.map((p) => (p.ageDays ?? 0) + 60)));
      for (const [key, ind] of Object.entries(GROWTH_INDICATORS)) {
        const lmsRows: Array<{ age_days: number; l: string; m: string; s: string }> = await this.dataSource.query(
          `SELECT age_days, l, m, s FROM who_growth_lms WHERE indicator = $1 AND sex = $2 AND age_days <= $3 AND age_days % 15 = 0 ORDER BY age_days`,
          [ind, sex, maxAge],
        );
        curves[key] = lmsRows.map((r) => {
          const lms: Lms = { l: Number(r.l), m: Number(r.m), s: Number(r.s) };
          const row: any = { ageDays: r.age_days };
          for (const [p, z] of Object.entries(PERCENTILE_Z)) row[p] = Math.round(valueAtZ(z, lms) * 100) / 100;
          return row;
        });
        for (const p of points) {
          const value = key === 'weight' ? p.weightKg : key === 'height' ? p.heightCm : p.headCm;
          if (value == null || p.ageDays == null || p.ageDays < 0 || p.ageDays > 1856) {
            p.percentiles[key] = null;
            continue;
          }
          const [lms] = await this.dataSource.query(
            `SELECT l, m, s FROM who_growth_lms WHERE indicator = $1 AND sex = $2 ORDER BY abs(age_days - $3) LIMIT 1`,
            [ind, sex, p.ageDays],
          );
          p.percentiles[key] = lms ? Math.round(percentileOfZ(zScore(value, { l: Number(lms.l), m: Number(lms.m), s: Number(lms.s) })) * 10) / 10 : null;
        }
      }
    } else {
      curves = {};
    }
    return { points, curves, whoAvailable };
  }

  // ─── Legacy data (old allergy / chronic fields and vaccination records) ────

  /** Once per patient, copy the old free-text fields into the booklet (decrypted in the app). */
  private async importLegacy(patient: PatientEntity) {
    const [doneRow] = await this.dataSource.query(
      `SELECT 1 FROM booklet_reminder_sent WHERE patient_id = $1 AND key = 'legacy_import'`,
      [patient.id],
    );
    if (doneRow) return;
    const rows: Partial<PatientConditionEntity>[] = [];
    for (const a of (patient as any).allergies ?? []) {
      if (String(a ?? '').trim()) rows.push({ kind: 'ALLERGY', label: String(a).trim() });
    }
    for (const c of (patient as any).chronicConditions ?? []) {
      if (String(c ?? '').trim()) rows.push({ kind: 'CHRONIC', label: String(c).trim() });
    }
    const recs = await this.records
      .find({ where: [{ patientId: patient.id }, ...(patient.userId ? [{ userId: patient.userId }] : [])] as any })
      .catch(() => [] as MedicalRecordEntity[]);
    const vaccines = await this.vaccines.find();
    const norm = (s: string) => s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
    for (const r of recs) {
      const data: any = (r as any).data ?? {};
      if (r.recordType === 'allergy' && data.allergen) {
        rows.push({ kind: 'ALLERGY', label: String(data.allergen), reaction: data.reaction ?? null });
      }
      if (r.recordType === 'vaccination' && data.vaccineName) {
        const name = norm(String(data.vaccineName));
        const match = vaccines.find((v) => norm(v.nameFr).includes(name) || name.includes(norm(v.code)) || name.includes(norm(v.nameFr)));
        await this.immunizations.save(
          this.immunizations.create({
            patientId: patient.id,
            vaccineId: match?.id ?? null,
            freeLabel: match ? null : String(data.vaccineName),
            administeredOn: (data.date || data.administeredOn || (r as any).createdAt?.toISOString?.() || iso(new Date())).slice(0, 10),
            lotNumber: data.batchNumber ?? null,
            site: data.site ?? null,
            source: 'LEGACY_IMPORT',
            verified: false,
          }),
        );
      }
    }
    // Avoid duplicates if the same allergy was in both places.
    const seen = new Set<string>();
    for (const row of rows) {
      const key = `${row.kind}:${norm(row.label as string)}`;
      if (seen.has(key)) continue;
      seen.add(key);
      await this.conditions.save(this.conditions.create({ ...row, patientId: patient.id, source: 'LEGACY_IMPORT', verified: false }));
    }
    await this.dataSource.query(
      `INSERT INTO booklet_reminder_sent (patient_id, key) VALUES ($1, 'legacy_import') ON CONFLICT DO NOTHING`,
      [patient.id],
    );
  }

  /** Once per patient: union of both lists (nothing resolved), then mirror. */
  private async reconcileOnce(patient: PatientEntity) {
    const [done] = await this.dataSource.query(
      `SELECT 1 FROM booklet_reminder_sent WHERE patient_id = $1 AND key = 'condition_sync_v2'`,
      [patient.id],
    );
    if (done) return;
    await this.syncFromLegacy(
      patient.id,
      { allergies: (patient as any).allergies ?? [], chronicConditions: (patient as any).chronicConditions ?? [] },
      { source: 'LEGACY_IMPORT' },
    );
    await this.mirrorToLegacy(patient.id);
    await this.dataSource.query(
      `INSERT INTO booklet_reminder_sent (patient_id, key) VALUES ($1, 'condition_sync_v2') ON CONFLICT DO NOTHING`,
      [patient.id],
    );
  }

  // ─── Writes ────────────────────────────────────────────────────────────────

  async addImmunization(patientId: string, actor: BookletActor, dto: any) {
    if (!dto.vaccineId && !dto.label?.trim()) throw new BadRequestException('Choose a vaccine or type its name');
    if (dto.vaccineId && !(await this.vaccines.findOne({ where: { id: dto.vaccineId } }))) throw new BadRequestException('Unknown vaccine');
    if (dto.administeredOn > iso(new Date())) throw new BadRequestException('The date cannot be in the future');
    const row = await this.immunizations.save(
      this.immunizations.create({
        patientId,
        vaccineId: dto.vaccineId ?? null,
        scheduleDoseId: dto.scheduleDoseId ?? null,
        freeLabel: dto.vaccineId ? null : dto.label.trim(),
        administeredOn: dto.administeredOn,
        lotNumber: dto.lotNumber?.trim() || null,
        site: dto.site ?? null,
        facilityId: actor.facilityId ?? null,
        doctorId: actor.doctorId ?? null,
        visitId: dto.visitId ?? null,
        source: actor.source,
        verified: actor.verified,
        documentId: dto.documentId ?? null,
        recordedByUserId: actor.userId,
        note: dto.note?.trim() || null,
      }),
    );
    return this.immunizationView(row);
  }

  async updateImmunization(patientId: string, id: string, actor: BookletActor, dto: any) {
    const row = await this.immunizations.findOne({ where: { id, patientId, deletedAt: IsNull() } });
    if (!row) throw new NotFoundException('Vaccination not found');
    this.assertEditable(row, actor);
    if (dto.administeredOn) row.administeredOn = dto.administeredOn;
    if (dto.lotNumber !== undefined) row.lotNumber = dto.lotNumber || null;
    if (dto.note !== undefined) row.note = dto.note || null;
    if (dto.documentId !== undefined) row.documentId = dto.documentId || null;
    if (dto.scheduleDoseId !== undefined) row.scheduleDoseId = dto.scheduleDoseId || null;
    return this.immunizationView(await this.immunizations.save(row));
  }

  /** A doctor confirms a declared entry (e.g. seen in the paper booklet). */
  async confirm(patientId: string, kind: 'immunization' | 'growth' | 'condition' | 'screening', id: string, actor: BookletActor) {
    if (!actor.verified) throw new ForbiddenException('Only a doctor can confirm');
    const repo: Repository<any> =
      kind === 'immunization' ? this.immunizations : kind === 'growth' ? this.growth : kind === 'condition' ? this.conditions : this.screenings;
    const row = await repo.findOne({ where: { id, patientId } });
    if (!row) throw new NotFoundException('Entry not found');
    row.verified = true;
    if ('doctorId' in row && !row.doctorId) row.doctorId = actor.doctorId ?? null;
    await repo.save(row);
    return { ok: true };
  }

  async remove(patientId: string, kind: 'immunization' | 'growth' | 'condition' | 'screening', id: string, actor: BookletActor) {
    const repo: Repository<any> =
      kind === 'immunization' ? this.immunizations : kind === 'growth' ? this.growth : kind === 'condition' ? this.conditions : this.screenings;
    const row = await repo.findOne({ where: { id, patientId } });
    if (!row || row.deletedAt) throw new NotFoundException('Entry not found');
    this.assertEditable(row, actor);
    row.deletedAt = new Date();
    await repo.save(row);
    if (kind === 'condition') await this.mirrorToLegacy(patientId);
    return { ok: true };
  }

  async addGrowth(patientId: string, actor: BookletActor, dto: any) {
    if (dto.weightKg == null && dto.heightCm == null && dto.headCm == null) throw new BadRequestException('Give at least one measurement');
    const row = await this.growth.save(
      this.growth.create({
        patientId,
        measuredOn: dto.measuredOn,
        weightKg: dto.weightKg != null ? String(dto.weightKg) : null,
        heightCm: dto.heightCm != null ? String(dto.heightCm) : null,
        headCm: dto.headCm != null ? String(dto.headCm) : null,
        source: actor.source,
        verified: actor.verified,
        visitId: dto.visitId ?? null,
        recordedByUserId: actor.userId,
      }),
    );
    return { id: row.id };
  }

  async addCondition(patientId: string, actor: BookletActor, dto: any) {
    if (!KINDS.includes(dto.kind)) throw new BadRequestException('Unknown kind');
    if (!dto.label?.trim()) throw new BadRequestException('Give a name');
    const row = await this.conditions.save(
      this.conditions.create({
        patientId,
        kind: dto.kind,
        code: dto.code?.trim().toUpperCase() || null,
        label: dto.label.trim(),
        relative: dto.relative ?? null,
        onsetDate: dto.onsetDate || null,
        status: dto.status === 'RESOLVED' ? 'RESOLVED' : 'ACTIVE',
        severity: dto.severity ?? null,
        reaction: dto.reaction?.trim() || null,
        note: dto.note?.trim() || null,
        source: actor.source,
        verified: actor.verified,
        recordedByUserId: actor.userId,
      }),
    );
    await this.mirrorToLegacy(patientId);
    return this.conditionView(row);
  }

  async updateCondition(patientId: string, id: string, actor: BookletActor, dto: any) {
    const row = await this.conditions.findOne({ where: { id, patientId, deletedAt: IsNull() } });
    if (!row) throw new NotFoundException('Entry not found');
    // Anyone with access may mark a condition resolved; other fields follow the edit rule.
    const onlyStatus = Object.keys(dto).every((k) => k === 'status');
    if (!onlyStatus) this.assertEditable(row, actor);
    for (const k of ['label', 'code', 'relative', 'onsetDate', 'severity', 'reaction', 'note'] as const) {
      if (dto[k] !== undefined) (row as any)[k] = dto[k] === '' ? null : dto[k];
    }
    if (dto.status) row.status = dto.status === 'RESOLVED' ? 'RESOLVED' : 'ACTIVE';
    const saved = await this.conditions.save(row);
    await this.mirrorToLegacy(patientId);
    return this.conditionView(saved);
  }

  // ─── One list of allergies / chronic conditions everywhere ────────────────
  // The booklet (patient_condition) is the reference. The old patient.allergies /
  // chronicConditions fields (clinic patient form, consultation alerts, prescriptions…)
  // are kept as a mirror, both ways, so every screen shows the same list.

  private static normLabel(s: string) {
    return String(s ?? '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/\s+/g, ' ').trim();
  }

  /** Active allergy / chronic labels of the booklet → patient fields. */
  async mirrorToLegacy(patientId: string) {
    const rows = await this.conditions.find({ where: { patientId, deletedAt: IsNull(), status: 'ACTIVE' }, order: { createdAt: 'ASC' } });
    const labels = (kind: string) => [...new Set(rows.filter((r) => r.kind === kind).map((r) => r.label.trim()).filter(Boolean))];
    await this.patients.update(patientId, { allergies: labels('ALLERGY'), chronicConditions: labels('CHRONIC') } as any);
  }

  /**
   * The patient fields were written (clinic patient form, account data…): bring the booklet
   * in line. New labels are added (recorded by the facility); with resolveMissing, labels
   * removed from the form are marked resolved, never deleted.
   */
  async syncFromLegacy(
    patientId: string,
    lists: { allergies?: string[] | null; chronicConditions?: string[] | null },
    opts: { resolveMissing?: boolean; source?: 'FACILITY' | 'SELF' | 'LEGACY_IMPORT' } = {},
  ) {
    const source = opts.source ?? 'FACILITY';
    const pairs: Array<['ALLERGY' | 'CHRONIC', string[] | null | undefined]> = [
      ['ALLERGY', lists.allergies],
      ['CHRONIC', lists.chronicConditions],
    ];
    for (const [kind, list] of pairs) {
      if (!Array.isArray(list)) continue;
      const wanted = new Map<string, string>();
      for (const l of list) {
        const label = String(l ?? '').trim();
        if (label) wanted.set(BookletService.normLabel(label), label);
      }
      const existing = await this.conditions.find({ where: { patientId, kind, deletedAt: IsNull() } });
      for (const [key, label] of wanted) {
        const hit = existing.find((c) => BookletService.normLabel(c.label) === key);
        if (!hit) {
          await this.conditions.save(
            this.conditions.create({ patientId, kind, label, source, verified: source === 'FACILITY', status: 'ACTIVE' }),
          );
        } else if (hit.status === 'RESOLVED') {
          hit.status = 'ACTIVE';
          await this.conditions.save(hit);
        }
      }
      if (opts.resolveMissing) {
        for (const c of existing) {
          if (c.status === 'ACTIVE' && !wanted.has(BookletService.normLabel(c.label))) {
            c.status = 'RESOLVED';
            await this.conditions.save(c);
          }
        }
      }
    }
  }

  @OnEvent('patient.health-lists.changed', { async: true })
  async onLegacyListsChanged(e: { patientId: string; allergies?: string[] | null; chronicConditions?: string[] | null; replace?: boolean }) {
    try {
      await this.syncFromLegacy(e.patientId, e, { resolveMissing: !!e.replace });
      await this.mirrorToLegacy(e.patientId);
    } catch (err: any) {
      this.logger.warn(`condition sync for ${e.patientId}: ${err?.message}`);
    }
  }

  async addScreening(patientId: string, actor: BookletActor, dto: any) {
    const rule = await this.rules.findOne({ where: { id: dto.ruleId } });
    if (!rule) throw new BadRequestException('Unknown screening');
    const row = await this.screenings.save(
      this.screenings.create({
        patientId,
        ruleId: rule.id,
        doneOn: dto.doneOn,
        resultNote: dto.note?.trim() || null,
        source: actor.source,
        verified: actor.verified,
        recordedByUserId: actor.userId,
      }),
    );
    return { id: row.id };
  }

  async savePregnancy(patientId: string, actor: BookletActor, dto: any) {
    const patient = await this.patients.findOne({ where: { id: patientId } });
    if (patient?.gender === 'MALE') throw new BadRequestException('Not applicable');
    if (dto.id) {
      const row = await this.pregnancies.findOne({ where: { id: dto.id, patientId } });
      if (!row) throw new NotFoundException('Pregnancy not found');
      if (dto.lmpDate) {
        this.assertEditable(row, actor);
        row.lmpDate = dto.lmpDate;
        row.edd = dto.edd || expectedDelivery(dto.lmpDate);
      }
      if (dto.status && ['DELIVERED', 'ENDED'].includes(dto.status)) {
        row.status = dto.status;
        row.endedOn = dto.endedOn || iso(new Date());
        row.outcome = dto.outcome ?? null;
      }
      if (dto.riskNote !== undefined) row.riskNote = dto.riskNote || null;
      if (actor.verified) row.verified = true;
      return this.pregnancyView(await this.pregnancies.save(row));
    }
    if (!dto.lmpDate) throw new BadRequestException('Give the first day of the last period');
    const active = await this.pregnancies.findOne({ where: { patientId, status: 'ACTIVE' } });
    if (active) throw new BadRequestException('A pregnancy is already being followed');
    const row = await this.pregnancies.save(
      this.pregnancies.create({
        patientId,
        lmpDate: dto.lmpDate,
        edd: dto.edd || expectedDelivery(dto.lmpDate),
        gravida: dto.gravida ?? null,
        para: dto.para ?? null,
        riskNote: dto.riskNote?.trim() || null,
        source: actor.source,
        verified: actor.verified,
        recordedByUserId: actor.userId,
      }),
    );
    this.events.emit('booklet.pregnancy.started', { patientId, pregnancyId: row.id });
    return this.pregnancyView(row);
  }

  async addVitals(patientId: string, actor: BookletActor, dto: any) {
    const has = ['temperature', 'bloodPressure', 'heartRate', 'oxygenSaturation', 'bloodSugar', 'weight'].some((k) => dto[k] != null && dto[k] !== '');
    if (!has) throw new BadRequestException('Give at least one value');
    const row = await this.vitals.save(
      this.vitals.create({
        patientId,
        clinicId: actor.facilityId ?? null,
        temperature: dto.temperature ?? null,
        bloodPressure: dto.bloodPressure ?? null,
        heartRate: dto.heartRate ?? null,
        oxygenSaturation: dto.oxygenSaturation ?? null,
        bloodSugar: dto.bloodSugar ?? null,
        weight: dto.weight ?? null,
        notes: dto.notes ?? null,
        loggedById: actor.userId,
        loggedAt: new Date(),
        hasAbnormalValues: false,
      } as any),
    );
    return { id: (row as any).id };
  }

  // ─── Sharing ───────────────────────────────────────────────────────────────

  /** Time-limited code to show the booklet to someone outside Shiffa (default 1 h). */
  async createShare(patientId: string, userId: string, hours = 1) {
    const h = Math.min(Math.max(1, Math.round(hours)), 24 * 7);
    const token = crypto.randomBytes(18).toString('base64url');
    await this.dataSource.query(
      `INSERT INTO booklet_share (patient_id, token_hash, created_by_user_id, expires_at) VALUES ($1, $2, $3, now() + ($4 || ' hours')::interval)`,
      [patientId, sha(token), userId, String(h)],
    );
    return { token, expiresInHours: h };
  }

  async revokeShares(patientId: string) {
    await this.dataSource.query(`UPDATE booklet_share SET revoked_at = now() WHERE patient_id = $1 AND revoked_at IS NULL`, [patientId]);
    return { ok: true };
  }

  /** Public, read-only, time-limited view (no documents, no contact details). */
  async publicShare(token: string) {
    const [row] = queryRows<{ patient_id: string; expires_at: Date }>(
      await this.dataSource.query(
        `UPDATE booklet_share SET access_count = access_count + 1
          WHERE token_hash = $1 AND revoked_at IS NULL AND expires_at > now()
          RETURNING patient_id, expires_at`,
        [sha(String(token ?? ''))],
      ),
    );
    if (!row?.patient_id) throw new NotFoundException('This code is not valid or has expired');
    const s = await this.summary(row.patient_id);
    return {
      expiresAt: row.expires_at,
      patient: { firstName: s.patient.firstName, lastName: s.patient.lastName, dateOfBirth: s.patient.dateOfBirth, gender: s.patient.gender, bloodType: s.patient.bloodType },
      vaccinations: { plan: s.vaccinations.plan, others: s.vaccinations.others },
      growth: s.growth,
      conditions: s.conditions,
      screenings: s.screenings.map(({ history, ...r }) => r),
      pregnancy: s.pregnancy,
      medications: s.medications,
    };
  }

  /**
   * The QR sticker stuck inside the paper booklet. It identifies the booklet
   * but shows nothing by itself: the reader needs a share code from the
   * patient, or must already be one of the patient's doctors.
   */
  async sticker(patientId: string, userId: string, regenerate = false) {
    if (regenerate) {
      await this.dataSource.query(`UPDATE booklet_sticker SET revoked_at = now() WHERE patient_id = $1 AND revoked_at IS NULL`, [patientId]);
    }
    const [existing] = await this.dataSource.query(
      `SELECT token FROM booklet_sticker WHERE patient_id = $1 AND revoked_at IS NULL ORDER BY created_at DESC LIMIT 1`,
      [patientId],
    );
    if (existing) return { token: existing.token };
    const token = crypto.randomBytes(12).toString('hex');
    await this.dataSource.query(`INSERT INTO booklet_sticker (patient_id, token, created_by_user_id) VALUES ($1, $2, $3)`, [patientId, token, userId]);
    return { token };
  }

  async patientOfSticker(token: string): Promise<string> {
    const [row] = await this.dataSource.query(
      `SELECT patient_id FROM booklet_sticker WHERE token = $1 AND revoked_at IS NULL`,
      [String(token ?? '').slice(0, 64)],
    );
    if (!row) throw new NotFoundException('Unknown booklet');
    return row.patient_id;
  }

  /** Scanning the sticker: a doctor already following the patient opens the booklet; others get nothing. */
  async stickerScan(token: string, user: any | null) {
    const patientId = await this.patientOfSticker(token);
    if (user?.sub && (await this.access.canReadPatient(user, patientId))) {
      return { access: true, patientId };
    }
    return { access: false };
  }

  // ─── Reminders ─────────────────────────────────────────────────────────────

  /**
   * Daily: vaccines due (7 days before, on the day, 14 days late) and
   * screenings due, to the person and their guardians. One reminder per
   * (patient, dose, step) thanks to booklet_reminder_sent.
   */
  @OnEvent('cron.booklet.daily')
  async dailyReminders() {
    const today = new Date();
    // Children under 19 (national calendar) + adults with repeat doses due soon.
    const kids: Array<{ id: string }> = await this.dataSource
      .query(
        `SELECT id FROM patient
          WHERE "dateOfBirth" IS NOT NULL AND "dateOfBirth" > now() - interval '19 years'
            AND COALESCE("isArchived", false) = false
          LIMIT 20000`,
      )
      .catch(() => []);
    const doses = await this.doses.find({ where: { scheduleCode: 'DZ_PEV', active: true, context: 'CHILD' } });
    const vaccines = new Map((await this.vaccines.find()).map((v) => [v.id, v]));
    let sent = 0;
    for (const { id } of kids) {
      const p = await this.patients.findOne({ where: { id } });
      if (!p) continue;
      const sex = p.gender === 'MALE' ? 'M' : p.gender === 'FEMALE' ? 'F' : null;
      const given = await this.immunizations.find({ where: { patientId: id, deletedAt: IsNull() } });
      const plan = vaccinationPlan(
        String(p.dateOfBirth).slice(0, 10),
        sex,
        doses.map(toPlanDose),
        given.map((g) => ({ id: g.id, vaccineId: g.vaccineId, scheduleDoseId: g.scheduleDoseId, administeredOn: String(g.administeredOn), verified: g.verified })),
        today,
      );
      for (const dose of plan) {
        if (dose.status === 'DONE' || dose.status === 'MISSED') continue;
        const delta = daysBetween(toDay(today), toDay(dose.dueOn));
        const step = delta === 7 ? 'J-7' : delta === 0 ? 'J0' : delta === -14 ? 'J+14' : null;
        if (!step) continue;
        const key = `vaccine:${dose.code}:${step}`;
        const inserted = await this.dataSource.query(
          `INSERT INTO booklet_reminder_sent (patient_id, key) VALUES ($1, $2) ON CONFLICT DO NOTHING RETURNING key`,
          [id, key],
        );
        if (!inserted.length) continue;
        const recipientIds = await patientNotificationRecipients(this.dataSource, id);
        if (!recipientIds.length) continue;
        const vaccine = vaccines.get(dose.vaccineId);
        const who = p.firstName ?? '';
        this.events.emit('notification.dispatch', {
          type: 'booklet.vaccine.due',
          category: notification_category.GENERAL_ALERT,
          recipientIds,
          title: step === 'J+14' ? `Vaccin en retard pour ${who}` : `Vaccin à faire pour ${who}`,
          message: `${vaccine?.nameFr ?? 'Vaccin'} · ${dose.label} · ${step === 'J-7' ? 'dans 7 jours' : step === 'J0' ? "aujourd'hui" : 'depuis 14 jours'}`,
          data: { patientId: id, route: '/User/Booklet' },
          channels: [NotificationChannel.IN_APP, NotificationChannel.SMS],
        });
        sent++;
      }
    }
    this.logger.log(`Booklet reminders sent: ${sent}`);
  }

  // ─── Photos of the paper booklet ───────────────────────────────────────────

  async pages(patientId: string) {
    return this.dataSource.query(
      `SELECT id, title, "createdAt" AS "createdAt", "fileExtension" AS "fileExtension"
         FROM medical_document
        WHERE patient_id = $1 AND "documentType" = 'carnet_page'
        ORDER BY "createdAt" DESC LIMIT 100`,
      [patientId],
    );
  }

  /** Photos of the paper booklet's pages (PDF / JPG / PNG, 15 at most, 15 MB each). */
  async addPages(patientId: string, userId: string, files: Array<{ originalname: string; size: number; buffer: Buffer }>) {
    if (!files?.length) throw new BadRequestException('Add at least one photo');
    if (files.length > 15) throw new BadRequestException('At most 15 pages at a time');
    const ids: string[] = [];
    for (const [i, f] of files.entries()) {
      const ext = (f.originalname.split('.').pop() ?? '').toLowerCase();
      if (!['jpg', 'jpeg', 'png', 'pdf'].includes(ext)) throw new BadRequestException('Only photos (JPG, PNG) or PDF');
      if (f.size > 15 * 1024 * 1024) throw new BadRequestException('Each page must be under 15 MB');
      const doc = await this.documents
        .uploadFileStreamed(Readable.from(f.buffer), f.size, ext, {
          patientId,
          uploaderId: userId,
          uploaderType: 'PATIENT',
          documentType: 'carnet_page',
          title: `Carnet de santé — page ${i + 1}`,
          documentDate: new Date().toISOString(),
          tags: ['carnet'],
        })
        .catch((e: any) => {
          const m = /ID: ([0-9a-f-]{36})/i.exec(e?.message ?? '');
          if (e?.status === 409 && m) return { id: m[1] } as any;
          throw e;
        });
      ids.push(doc.id);
    }
    return { documentIds: ids };
  }

  // ─── PDF data ──────────────────────────────────────────────────────────────

  async immunizationForSticker(patientId: string, immunizationId: string) {
    const row = await this.immunizations.findOne({ where: { id: immunizationId, patientId, deletedAt: IsNull() } });
    if (!row) throw new NotFoundException('Vaccination not found');
    const vaccine = row.vaccineId ? await this.vaccines.findOne({ where: { id: row.vaccineId } }) : null;
    const dose = row.scheduleDoseId ? await this.doses.findOne({ where: { id: row.scheduleDoseId } }) : null;
    const [doctor] = row.doctorId
      ? await this.dataSource.query(`SELECT u."firstName", u."lastName" FROM doctor d JOIN "user" u ON u.id = d.user_id WHERE d.id = $1`, [row.doctorId])
      : [];
    const [facility] = row.facilityId ? await this.dataSource.query(`SELECT name FROM clinic WHERE id = $1`, [row.facilityId]) : [];
    const patient = await this.patients.findOne({ where: { id: patientId } });
    return {
      vaccine: vaccine?.nameFr ?? row.freeLabel ?? 'Vaccin',
      dose: dose?.doseLabel ?? null,
      date: String(row.administeredOn),
      lot: row.lotNumber,
      doctor: doctor ? `Dr ${doctor.firstName ?? ''} ${doctor.lastName ?? ''}`.trim() : null,
      facility: facility?.name ?? null,
      verified: row.verified,
      patientName: patient ? `${patient.lastName ?? ''} ${patient.firstName ?? ''}`.trim() : '',
    };
  }

  async ruleIds(codes: string[]) {
    return (await this.rules.find({ where: { code: In(codes) } })).map((r) => r.id);
  }
}
