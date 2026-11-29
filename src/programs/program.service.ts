import { BadRequestException, Injectable, Logger, NotFoundException, OnModuleInit } from '@nestjs/common';
import { DataSource } from 'typeorm';
import { EventEmitter2, OnEvent } from '@nestjs/event-emitter';
import { BookletService } from 'src/booklet/booklet.service';
import { patientNotificationRecipients } from 'src/patient/patient-recipients';
import { notification_category, NotificationChannel } from 'src/common/enum/all.enum';
import { addDays, applicableScreenings, ageYears, daysBetween, iso, toDay } from 'src/booklet/booklet-rules';
import { PROGRAMS, SeedProgram, SeedStep } from './seed/programs.data';
import { queryRows } from 'src/common/utils/query-rows';

/** Steps older than this when enrolling are not created (except vaccines, read from the booklet). */
const PAST_STEPS_KEPT_DAYS = 30;
/** A booklet / lab entry this many days before the due date counts for the step. */
const EARLY_MATCH_DAYS = 45;

interface TemplateRow {
  id: string;
  code: string;
  category: string;
  title: any;
  summary: any;
  anchor: 'ENROLL' | 'DOB' | 'LMP';
  audience: any;
  steps: SeedStep[];
  version: number;
}

/**
 * Guided health programs (phase A3). A template is a list of dated steps;
 * enrolling a person materialises them (repeats included). Vaccine,
 * screening and lab steps tick themselves from the carnet de santé and the
 * lab results; measurement steps write into the booklet.
 */
@Injectable()
export class ProgramService implements OnModuleInit {
  private readonly logger = new Logger(ProgramService.name);

  constructor(
    private readonly dataSource: DataSource,
    private readonly booklet: BookletService,
    private readonly events: EventEmitter2,
  ) {}

  async onModuleInit() {
    try {
      let sort = 0;
      for (const p of PROGRAMS) {
        sort += 10;
        await this.dataSource.query(
          `INSERT INTO program_template (code, category, title, summary, anchor, audience, steps, sort, updated_at)
           VALUES ($1, $2, $3, $4, $5, $6, $7, $8, now())
           ON CONFLICT (code) DO UPDATE SET category = $2, title = $3, summary = $4, anchor = $5, audience = $6,
             steps = $7, sort = $8, updated_at = now(),
             version = CASE WHEN program_template.steps::text = $7::text THEN program_template.version ELSE program_template.version + 1 END`,
          [p.code, p.category, JSON.stringify(p.title), JSON.stringify(p.summary), p.anchor, JSON.stringify(p.audience), JSON.stringify(p.steps), sort],
        );
      }
    } catch (e: any) {
      this.logger.warn(`Programs seed skipped: ${e?.message}`);
    }
  }

  private async templates(): Promise<TemplateRow[]> {
    return this.dataSource.query(`SELECT * FROM program_template WHERE active = true ORDER BY sort`);
  }

  private async facts(patientId: string) {
    const [p] = await this.dataSource.query(`SELECT "dateOfBirth", gender FROM patient WHERE id = $1`, [patientId]);
    if (!p) throw new NotFoundException('Patient not found');
    const conds: Array<{ code: string }> = await this.dataSource.query(
      `SELECT code FROM patient_condition WHERE patient_id = $1 AND status = 'ACTIVE' AND deleted_at IS NULL AND code IS NOT NULL`,
      [patientId],
    );
    const [preg] = await this.dataSource.query(`SELECT lmp_date FROM pregnancy WHERE patient_id = $1 AND status = 'ACTIVE' LIMIT 1`, [patientId]);
    const dob = p.dateOfBirth ? new Date(p.dateOfBirth).toISOString().slice(0, 10) : null;
    return {
      dob,
      sex: p.gender === 'MALE' ? ('M' as const) : p.gender === 'FEMALE' ? ('F' as const) : null,
      age: ageYears(dob),
      codes: conds.map((c) => c.code.toUpperCase()),
      lmp: preg?.lmp_date ? new Date(preg.lmp_date).toISOString().slice(0, 10) : null,
    };
  }

  private matches(t: TemplateRow, f: Awaited<ReturnType<ProgramService['facts']>>) {
    const a = t.audience ?? {};
    if (a.pregnancy && !f.lmp) return false;
    if (a.sexes?.length && (!f.sex || !a.sexes.includes(f.sex))) return false;
    if (a.minAgeYears != null && (f.age === null || f.age < a.minAgeYears)) return false;
    if (a.maxAgeYears != null && (f.age === null || f.age > a.maxAgeYears)) return false;
    if (a.conditionCodes?.length && !a.conditionCodes.some((c: string) => f.codes.includes(c))) return false;
    return true;
  }

  // ─── Catalog & suggestions ─────────────────────────────────────────────────

  async catalog(patientId: string) {
    const [all, f, enrolled, dismissed] = await Promise.all([
      this.templates(),
      this.facts(patientId),
      this.dataSource.query(`SELECT template_id FROM program_enrollment WHERE patient_id = $1 AND status = 'ACTIVE'`, [patientId]),
      this.dataSource.query(`SELECT template_id FROM program_suggestion_dismissal WHERE patient_id = $1`, [patientId]),
    ]);
    const enrolledIds = new Set(enrolled.map((r: any) => r.template_id));
    const dismissedIds = new Set(dismissed.map((r: any) => r.template_id));
    return all.map((t) => ({
      id: t.id,
      code: t.code,
      category: t.category,
      title: t.title,
      summary: t.summary,
      anchor: t.anchor,
      stepCount: (t.steps ?? []).length,
      suggested: this.matches(t, f) && !enrolledIds.has(t.id) && !dismissedIds.has(t.id),
      eligible: this.matches(t, f),
      enrolled: enrolledIds.has(t.id),
      missing: t.anchor === 'DOB' && !f.dob ? 'DOB' : t.anchor === 'LMP' && !f.lmp ? 'LMP' : null,
    }));
  }

  async dismiss(patientId: string, templateId: string) {
    await this.dataSource.query(
      `INSERT INTO program_suggestion_dismissal (patient_id, template_id) VALUES ($1, $2) ON CONFLICT DO NOTHING`,
      [patientId, templateId],
    );
    return { ok: true };
  }

  // ─── Enrolment ─────────────────────────────────────────────────────────────

  async enroll(patientId: string, userId: string, templateId: string, source: 'SELF' | 'FAMILY' | 'DOCTOR' = 'SELF') {
    const [t] = (await this.dataSource.query(`SELECT * FROM program_template WHERE id = $1 AND active = true`, [templateId])) as TemplateRow[];
    if (!t) throw new NotFoundException('Program not found');
    const f = await this.facts(patientId);
    const anchor = t.anchor === 'DOB' ? f.dob : t.anchor === 'LMP' ? f.lmp : iso(new Date());
    if (!anchor) {
      throw new BadRequestException({
        code: t.anchor === 'DOB' ? 'PROGRAM_NEEDS_DOB' : 'PROGRAM_NEEDS_PREGNANCY',
        message: t.anchor === 'DOB' ? 'Add the date of birth first' : 'Start following the pregnancy in the health booklet first',
      });
    }
    const [existing] = await this.dataSource.query(
      `SELECT id FROM program_enrollment WHERE patient_id = $1 AND template_id = $2 AND status = 'ACTIVE'`,
      [patientId, t.id],
    );
    if (existing) return this.detail(patientId, existing.id);

    // Screening steps that do not apply to this person (age / sex) are left out.
    const rules = await this.dataSource.query(
      `SELECT id, code, sex, age_min_years AS "ageMinYears", age_max_years AS "ageMaxYears", interval_months AS "intervalMonths", condition_codes AS "conditionCodes" FROM screening_rule WHERE active = true`,
    );
    const applicable = new Set(applicableScreenings(rules, f.dob, f.sex, f.codes).map((r) => r.code));

    const today = toDay(new Date());
    const base = toDay(anchor);
    const occurrences: Array<{ key: string; due: string }> = [];
    for (const s of t.steps) {
      if (s.type === 'SCREENING' && s.screeningCode && !applicable.has(s.screeningCode)) continue;
      const count = s.repeatEveryDays ? Math.max(1, s.repeatCount ?? 1) : 1;
      for (let i = 0; i < count; i++) {
        const due = addDays(base, s.offsetDays + i * (s.repeatEveryDays ?? 0));
        const ageOfStep = daysBetween(due, today);
        if (ageOfStep > PAST_STEPS_KEPT_DAYS && s.type !== 'VACCINE') continue;
        occurrences.push({ key: count > 1 ? `${s.key}#${i + 1}` : s.key, due: iso(due) });
      }
    }

    const id = await this.dataSource.transaction(async (m) => {
      const [row] = await m.query(
        `INSERT INTO program_enrollment (patient_id, template_id, template_version, anchor_date, source, enrolled_by_user_id)
         VALUES ($1, $2, $3, $4, $5, $6) RETURNING id`,
        [patientId, t.id, t.version, anchor, source, userId],
      );
      for (const o of occurrences) {
        await m.query(`INSERT INTO program_step_state (enrollment_id, step_key, due_on) VALUES ($1, $2, $3)`, [row.id, o.key, o.due]);
      }
      return row.id as string;
    });
    return this.detail(patientId, id);
  }

  async stop(patientId: string, enrollmentId: string) {
    const res = await this.dataSource.query(
      `UPDATE program_enrollment SET status = 'STOPPED', ended_at = now() WHERE id = $1 AND patient_id = $2 AND status = 'ACTIVE' RETURNING id`,
      [enrollmentId, patientId],
    );
    if (!queryRows(res).length) throw new NotFoundException('Program not found');
    return { ok: true };
  }

  async mine(patientId: string) {
    const rows: any[] = await this.dataSource.query(
      `SELECT e.id, e.status, e.anchor_date AS "anchorDate", e.created_at AS "createdAt", t.id AS "templateId",
              t.code, t.title, t.category,
              count(s.*)::int AS total,
              count(s.*) FILTER (WHERE s.status <> 'PENDING')::int AS done,
              min(s.due_on) FILTER (WHERE s.status = 'PENDING') AS "nextDue"
         FROM program_enrollment e
         JOIN program_template t ON t.id = e.template_id
         LEFT JOIN program_step_state s ON s.enrollment_id = e.id
        WHERE e.patient_id = $1 AND e.status = 'ACTIVE'
        GROUP BY e.id, t.id
        ORDER BY e.created_at DESC`,
      [patientId],
    );
    // Auto-ticked steps count too.
    for (const r of rows) {
      const d = await this.detail(patientId, r.id).catch(() => null);
      if (d) {
        r.done = d.steps.filter((s: any) => s.status !== 'PENDING').length;
        r.total = d.steps.length;
        r.nextDue = d.steps.find((s: any) => s.status === 'PENDING')?.dueOn ?? null;
      }
    }
    return rows;
  }

  /** Steps of an enrolment, with their content and state (auto-ticked from the booklet / lab). */
  async detail(patientId: string, enrollmentId: string) {
    const [e] = await this.dataSource.query(
      `SELECT e.*, t.code, t.title, t.summary, t.category, t.steps
         FROM program_enrollment e JOIN program_template t ON t.id = e.template_id
        WHERE e.id = $1 AND e.patient_id = $2`,
      [enrollmentId, patientId],
    );
    if (!e) throw new NotFoundException('Program not found');
    const states: any[] = await this.dataSource.query(
      `SELECT step_key, due_on, status, completed_at, answer, score FROM program_step_state WHERE enrollment_id = $1 ORDER BY due_on, step_key`,
      [enrollmentId],
    );
    const byKey = new Map<string, SeedStep>((e.steps as SeedStep[]).map((s) => [s.key, s]));
    const evidence = await this.evidence(patientId);
    const steps = states
      .map((st) => {
        const def = byKey.get(String(st.step_key).split('#')[0]);
        if (!def) return null;
        const dueOn = new Date(st.due_on).toISOString().slice(0, 10);
        const auto = st.status === 'PENDING' ? this.autoDone(def, dueOn, evidence) : null;
        return {
          key: st.step_key,
          type: def.type,
          dueOn,
          status: auto ? 'DONE' : st.status,
          auto: !!auto,
          autoDate: auto,
          completedAt: st.completed_at,
          answer: st.answer,
          score: st.score,
          title: def.title,
          body: def.body ?? null,
          items: def.items ?? null,
          quiz: def.quiz ? { question: def.quiz.question, options: def.quiz.options.map((o) => ({ fr: o.fr, en: o.en, ar: o.ar })), explanation: st.status === 'DONE' ? def.quiz.explanation : null } : null,
          measurement: def.measurement ?? null,
          vaccineCode: def.vaccineCode ?? null,
          screeningCode: def.screeningCode ?? null,
          specialty: def.specialty ?? null,
          labTests: def.labTests ?? null,
        };
      })
      .filter(Boolean) as any[];
    return {
      id: e.id,
      code: e.code,
      title: e.title,
      summary: e.summary,
      category: e.category,
      status: e.status,
      anchorDate: new Date(e.anchor_date).toISOString().slice(0, 10),
      steps,
    };
  }

  /** Dates of vaccines / screenings / lab tests already in the person's record. */
  private async evidence(patientId: string) {
    const [vaccines, screenings, labs] = await Promise.all([
      this.dataSource.query(
        `SELECT v.code, max(i.administered_on)::text AS last, array_agg(i.administered_on::text) AS dates
           FROM patient_immunization i JOIN vaccine v ON v.id = i.vaccine_id
          WHERE i.patient_id = $1 AND i.deleted_at IS NULL GROUP BY v.code`,
        [patientId],
      ),
      this.dataSource.query(
        `SELECT r.code, array_agg(s.done_on::text) AS dates FROM patient_screening s JOIN screening_rule r ON r.id = s.rule_id
          WHERE s.patient_id = $1 AND s.deleted_at IS NULL GROUP BY r.code`,
        [patientId],
      ),
      this.dataSource
        .query(
          `SELECT DISTINCT t.code, p.code AS panel, v.bio_validated_at::date::text AS at
             FROM lab_result_value v
             JOIN lab_order_item i ON i.id = v.order_item_id
             JOIN lab_test t ON t.id = v.test_id
             LEFT JOIN lab_panel p ON p.id = i.panel_id
            WHERE v.patient_id = $1 AND v.bio_validated_at IS NOT NULL`,
          [patientId],
        )
        .catch(() => []),
    ]);
    return {
      vaccines: new Map<string, string[]>(vaccines.map((r: any) => [r.code, r.dates])),
      screenings: new Map<string, string[]>(screenings.map((r: any) => [r.code, r.dates])),
      labs: labs as Array<{ code: string; panel: string | null; at: string }>,
    };
  }

  private autoDone(def: SeedStep, dueOn: string, ev: Awaited<ReturnType<ProgramService['evidence']>>): string | null {
    const from = iso(addDays(toDay(dueOn), -EARLY_MATCH_DAYS));
    const pick = (dates: string[] | undefined) => (dates ?? []).filter((d) => d >= from).sort()[0] ?? null;
    if (def.type === 'VACCINE' && def.vaccineCode) return pick(ev.vaccines.get(def.vaccineCode));
    if (def.type === 'SCREENING' && def.screeningCode) return pick(ev.screenings.get(def.screeningCode));
    if (def.type === 'LAB' && def.labTests?.length) {
      const dates = ev.labs.filter((l) => def.labTests!.includes(l.code) || (l.panel && def.labTests!.includes(l.panel))).map((l) => l.at);
      return pick(dates);
    }
    return null;
  }

  /**
   * Complete a step. Quiz: the chosen option is kept and scored. Measurement:
   * the value goes into the carnet de santé (growth or vitals).
   */
  async complete(
    patientId: string,
    userId: string,
    enrollmentId: string,
    stepKey: string,
    dto: { skip?: boolean; answer?: number; checked?: number[]; value?: number; bloodPressure?: string },
    familyAct: boolean,
  ) {
    const detail = await this.detail(patientId, enrollmentId);
    const step = detail.steps.find((s: any) => s.key === stepKey);
    if (!step) throw new NotFoundException('Step not found');
    const [e] = await this.dataSource.query(`SELECT t.steps FROM program_enrollment e JOIN program_template t ON t.id = e.template_id WHERE e.id = $1`, [enrollmentId]);
    const def = (e.steps as SeedStep[]).find((s) => s.key === stepKey.split('#')[0])!;
    let answer: string | null = null;
    let score: number | null = null;

    if (!dto.skip) {
      if (def.type === 'QUIZ' && def.quiz) {
        if (dto.answer == null || !def.quiz.options[dto.answer]) throw new BadRequestException('Choose an answer');
        answer = String(dto.answer);
        score = def.quiz.options[dto.answer].correct ? 1 : 0;
      }
      if (def.type === 'CHECKLIST') answer = JSON.stringify(dto.checked ?? []);
      if (def.type === 'MEASUREMENT') {
        const actor = { userId, verified: false, source: familyAct ? ('FAMILY' as const) : ('SELF' as const) };
        const today = iso(new Date());
        if (def.measurement === 'bp') {
          if (!/^\d{2,3}\/\d{2,3}$/.test(dto.bloodPressure ?? '')) throw new BadRequestException('Give the blood pressure as 120/80');
          await this.booklet.addVitals(patientId, actor, { bloodPressure: dto.bloodPressure });
          answer = dto.bloodPressure!;
        } else {
          if (dto.value == null || !(dto.value > 0)) throw new BadRequestException('Give the measurement');
          if (def.measurement === 'glucose') await this.booklet.addVitals(patientId, actor, { bloodSugar: dto.value });
          else
            await this.booklet.addGrowth(patientId, actor, {
              measuredOn: today,
              ...(def.measurement === 'weight' ? { weightKg: dto.value } : def.measurement === 'height' ? { heightCm: dto.value } : { headCm: dto.value }),
            });
          answer = String(dto.value);
        }
      }
    }
    await this.dataSource.query(
      `UPDATE program_step_state SET status = $3, completed_at = now(), answer = $4, score = $5
        WHERE enrollment_id = $1 AND step_key = $2`,
      [enrollmentId, stepKey, dto.skip ? 'SKIPPED' : 'DONE', answer, score],
    );
    const pending = await this.dataSource.query(
      `SELECT 1 FROM program_step_state WHERE enrollment_id = $1 AND status = 'PENDING' LIMIT 1`,
      [enrollmentId],
    );
    if (!pending.length) {
      await this.dataSource.query(`UPDATE program_enrollment SET status = 'COMPLETED', ended_at = now() WHERE id = $1`, [enrollmentId]);
    }
    return this.detail(patientId, enrollmentId);
  }

  // ─── This week (dashboard) ─────────────────────────────────────────────────

  /** Steps due in the next 7 days (or late by < 30 days) for the user and the people they follow. */
  async week(userId: string) {
    const people: Array<{ id: string; first_name: string }> = await this.dataSource.query(
      `SELECT p.id FROM patient p WHERE p.user_id = $1
       UNION SELECT l.patient_id FROM family_link l WHERE l.grantee_user_id = $1 AND l.status = 'ACTIVE'`,
      [userId],
    );
    const out: any[] = [];
    for (const { id } of people) {
      const enrollments: Array<{ id: string }> = await this.dataSource.query(
        `SELECT id FROM program_enrollment WHERE patient_id = $1 AND status = 'ACTIVE'`,
        [id],
      );
      for (const en of enrollments) {
        const d = await this.detail(id, en.id).catch(() => null);
        if (!d) continue;
        const today = toDay(new Date());
        for (const s of d.steps) {
          if (s.status !== 'PENDING') continue;
          const delta = daysBetween(today, toDay(s.dueOn));
          if (delta > 7 || delta < -PAST_STEPS_KEPT_DAYS) continue;
          out.push({ patientId: id, enrollmentId: d.id, program: d.title, key: s.key, type: s.type, title: s.title, dueOn: s.dueOn, late: delta < 0 });
        }
      }
    }
    return out.sort((a, b) => a.dueOn.localeCompare(b.dueOn)).slice(0, 30);
  }

  // ─── Reminders ─────────────────────────────────────────────────────────────

  /** Daily: tell the person (and their guardians) about steps due today. */
  @OnEvent('cron.programs.daily')
  async dailyReminders() {
    const due: any[] = await this.dataSource
      .query(
        `SELECT s.id, s.step_key, e.patient_id, e.id AS enrollment_id, t.title AS program, t.steps
           FROM program_step_state s
           JOIN program_enrollment e ON e.id = s.enrollment_id AND e.status = 'ACTIVE'
           JOIN program_template t ON t.id = e.template_id
          WHERE s.status = 'PENDING' AND s.due_on = current_date
          LIMIT 20000`,
      )
      .catch(() => []);
    let sent = 0;
    for (const d of due) {
      const def = (d.steps as SeedStep[]).find((s) => s.key === String(d.step_key).split('#')[0]);
      if (!def || def.type === 'VACCINE') continue; // vaccines are reminded by the booklet
      const inserted = await this.dataSource.query(
        `INSERT INTO booklet_reminder_sent (patient_id, key) VALUES ($1, $2) ON CONFLICT DO NOTHING RETURNING key`,
        [d.patient_id, `program:${d.id}`],
      );
      if (!inserted.length) continue;
      const recipientIds = await patientNotificationRecipients(this.dataSource, d.patient_id);
      if (!recipientIds.length) continue;
      this.events.emit('notification.dispatch', {
        type: 'program.step.due',
        category: notification_category.GENERAL_ALERT,
        recipientIds,
        title: d.program?.fr ?? 'Programme santé',
        message: def.title.fr,
        data: { patientId: d.patient_id, route: `/User/Programs/${d.enrollment_id}` },
        channels: [NotificationChannel.IN_APP],
      });
      sent++;
    }
    this.logger.log(`Program reminders sent: ${sent}`);
  }

  static programs(): SeedProgram[] {
    return PROGRAMS;
  }
}
