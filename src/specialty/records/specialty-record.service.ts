import { BadRequestException, ForbiddenException, Injectable, Logger, NotFoundException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { DataSource, In, IsNull, Repository } from 'typeorm';
import { PatientAccessService } from 'src/patient/patient-access.service';
import { BookletService } from 'src/booklet/booklet.service';
import { resolveSpecialty, specialtyModules } from '../catalog/specialty-catalog.service';
import type { SpecialtyModuleKey } from '../catalog/specialties.data';
import { SpecialtyEpisodeEntity, SpecialtyRecordEntity } from './entity/specialty-record.entity';
import { EPISODE_KINDS, RECORD_TYPES, getEpisodeKind, getRecordType } from './record-types';
import { computeValues, evaluateFlags, formatValue, serializeEpisodeKind, serializeRecordType, validateData } from './record-types/engine';
import type { ComputeContext, EpisodeKindDef, RecordTypeDef } from './record-types/types';
import { effectiveLmp } from './record-types/gynecology';

const DAY = /^\d{4}-\d{2}-\d{2}$/;
/** Field types drawn as 3D charts, whose pictures are kept for the PDF. */
const CHART_FIELD_TYPES = ['mapPoint', 'joints', 'marks'];
const CHART_IMAGE = /^data:image\/(jpeg|png);base64,[A-Za-z0-9+/]+=*$/;
const CHART_IMAGE_MAX = 1_400_000; // characters of base64 ≈ 1 MB
const today = () => new Date().toISOString().slice(0, 10);

export interface SpecialtyActor {
  userId: string;
  doctorId: string | null;
  facilityId: string | null;
  specialtyKey: string | null;
  modules: SpecialtyModuleKey[];
}

type PatientCtx = ComputeContext['patient'];

@Injectable()
export class SpecialtyRecordService {
  private readonly logger = new Logger(SpecialtyRecordService.name);

  constructor(
    @InjectRepository(SpecialtyRecordEntity) private readonly records: Repository<SpecialtyRecordEntity>,
    @InjectRepository(SpecialtyEpisodeEntity) private readonly episodes: Repository<SpecialtyEpisodeEntity>,
    private readonly access: PatientAccessService,
    private readonly booklet: BookletService,
    private readonly dataSource: DataSource,
  ) {}

  // ─── Definitions ───────────────────────────────────────────────────────────

  definitions() {
    return {
      recordTypes: RECORD_TYPES.map(serializeRecordType),
      episodeKinds: EPISODE_KINDS.map(serializeEpisodeKind),
    };
  }

  // ─── Access ────────────────────────────────────────────────────────────────

  /** A doctor with clinical access to the patient; carries the doctor's specialty modules. */
  async doctorActor(user: any, patientId: string): Promise<SpecialtyActor> {
    if (!(await this.access.canClinicalPatient(user, patientId))) {
      throw new ForbiddenException('Only a doctor of this patient can record here');
    }
    return this.actorOf(user);
  }

  /** Modules of the reader (empty for anyone who is not a doctor): decides who sees confidential records. */
  async readerModules(user: any): Promise<SpecialtyModuleKey[]> {
    return (await this.actorOf(user).catch(() => null))?.modules ?? [];
  }

  private async actorOf(user: any): Promise<SpecialtyActor> {
    const facilityId = user.activeFacilityId ?? null;
    const facilityDoctorId = facilityId ? await this.access.getFacilityDoctorId(user, facilityId) : null;
    const [doc] = await this.dataSource.query(
      facilityDoctorId
        ? `SELECT id, specialization FROM doctor WHERE id = $1`
        : `SELECT id, specialization FROM doctor WHERE user_id = $1 LIMIT 1`,
      [facilityDoctorId ?? user.sub],
    );
    const specialtyKey = resolveSpecialty(doc?.specialization) ?? null;
    return { userId: user.sub, doctorId: doc?.id ?? null, facilityId, specialtyKey, modules: specialtyModules(specialtyKey) };
  }

  async assertCanRead(user: any, patientId: string) {
    if (!(await this.access.canReadPatient(user, patientId))) throw new ForbiddenException('No access to this patient');
  }

  /** Confidential record types are read only by doctors of their module (never by the patient). */
  private canSee(recordType: string, readerModules: SpecialtyModuleKey[]) {
    const def = getRecordType(recordType);
    return !def?.confidential || readerModules.includes(def.module);
  }

  private assertModule(actor: SpecialtyActor, module: SpecialtyModuleKey) {
    if (!actor.modules.includes(module)) {
      throw new ForbiddenException('This record belongs to another specialty');
    }
  }

  private async patientCtx(patientId: string): Promise<PatientCtx> {
    const [p] = await this.dataSource.query(`SELECT gender, "dateOfBirth" FROM patient WHERE id = $1`, [patientId]);
    if (!p) throw new NotFoundException('Patient not found');
    return {
      sex: p.gender === 'MALE' ? 'M' : p.gender === 'FEMALE' ? 'F' : null,
      dateOfBirth: p.dateOfBirth ? String(p.dateOfBirth instanceof Date ? p.dateOfBirth.toISOString() : p.dateOfBirth).slice(0, 10) : null,
    };
  }

  // ─── Views (computed values and flags derived on read) ─────────────────────

  private episodeView(e: SpecialtyEpisodeEntity, patient: PatientCtx) {
    const def = getEpisodeKind(e.kind);
    const ctx: ComputeContext = { recordedOn: e.startedOn, patient, episode: e.data };
    const computed = def ? computeValues(def.computed, e.data, ctx) : {};
    const values = { ...e.data, ...computed };
    return {
      id: e.id,
      kind: e.kind,
      status: e.status,
      startedOn: e.startedOn,
      endedOn: e.endedOn,
      data: e.data,
      computed,
      flags: def ? evaluateFlags(def.flags, values, ctx) : [],
      banner: def?.banner && e.status === 'ACTIVE' ? def.banner(values, ctx) : null,
      doctorId: e.doctorId,
      facilityId: e.facilityId,
      createdAt: e.createdAt,
    };
  }

  private recordView(r: SpecialtyRecordEntity, patient: PatientCtx, episode: SpecialtyEpisodeEntity | null) {
    const def = getRecordType(r.recordType);
    const ctx: ComputeContext = { recordedOn: r.recordedOn, patient, episode: episode?.data ?? null };
    const computed = def ? computeValues(def.computed, r.data, ctx) : {};
    return {
      id: r.id,
      recordType: r.recordType,
      module: def?.module ?? null,
      episodeId: r.episodeId,
      visitId: r.visitId,
      recordedOn: r.recordedOn,
      data: r.data,
      computed,
      flags: def ? evaluateFlags(def.flags, { ...r.data, ...computed }, ctx) : [],
      attachments: r.attachments ?? [],
      doctorId: r.doctorId,
      facilityId: r.facilityId,
      recordedByUserId: r.recordedByUserId,
      createdAt: r.createdAt,
      updatedAt: r.updatedAt,
    };
  }

  /** Records + episodes of a patient, optionally for one module. */
  async overview(patientId: string, module?: string, readerModules: SpecialtyModuleKey[] = []) {
    if (!patientId) throw new NotFoundException('Patient not found');
    const patient = await this.patientCtx(patientId);
    if (!module || module === 'PREGNANCY') await this.adoptBookletPregnancy(patientId, patient).catch((e) => this.logger.warn(`adopt pregnancy: ${e?.message}`));

    const kinds = module ? EPISODE_KINDS.filter((k) => k.module === module).map((k) => k.key) : undefined;
    const types = module ? RECORD_TYPES.filter((t) => t.module === module).map((t) => t.key) : undefined;
    const [eps, recs] = await Promise.all([
      kinds && !kinds.length
        ? Promise.resolve([] as SpecialtyEpisodeEntity[])
        : this.episodes.find({ where: { patientId, deletedAt: IsNull(), ...(kinds ? { kind: In(kinds) } : {}) }, order: { startedOn: 'DESC' } }),
      types && !types.length
        ? Promise.resolve([] as SpecialtyRecordEntity[])
        : this.records.find({ where: { patientId, deletedAt: IsNull(), ...(types ? { recordType: In(types) } : {}) }, order: { recordedOn: 'DESC', createdAt: 'DESC' } }),
    ]);
    const epById = new Map(eps.map((e) => [e.id, e]));
    return {
      patient,
      episodes: eps.map((e) => this.episodeView(e, patient)),
      records: recs.filter((r) => this.canSee(r.recordType, readerModules)).map((r) => this.recordView(r, patient, r.episodeId ? epById.get(r.episodeId) ?? null : null)),
    };
  }

  /** Computed values and flags of unsaved input (live preview in the form). */
  async preview(patientId: string, recordType: string, body: { data?: any; recordedOn?: string; episodeId?: string }) {
    const def = this.recordDef(recordType);
    const patient = await this.patientCtx(patientId);
    const episode = body.episodeId ? await this.episodes.findOne({ where: { id: body.episodeId, patientId } }) : null;
    const { data } = validateData(def.fields, body.data);
    const ctx: ComputeContext = { recordedOn: DAY.test(body.recordedOn ?? '') ? body.recordedOn! : today(), patient, episode: episode?.data ?? null };
    const computed = computeValues(def.computed, data, ctx);
    return { computed, flags: evaluateFlags(def.flags, { ...data, ...computed }, ctx) };
  }

  /**
   * The specialty records written during a visit, as text for the visit
   * report PDF: one block per record (title, label/value rows, flags), with
   * the banner of the follow-up it belongs to (e.g. "24+3 SA · terme …").
   */
  /**
   * Pictures of the 3D charts: one image per chart field that has a value
   * (body spot, joints, eye / ear marks), JPEG or PNG, ~1 MB at most each.
   * Anything else is dropped (not an error: the PDF then draws the 2D chart).
   */
  checkChartImages(def: RecordTypeDef, data: Record<string, any>, raw: unknown): Record<string, string> | null {
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
    const out: Record<string, string> = {};
    for (const f of def.fields) {
      if (!CHART_FIELD_TYPES.includes(f.type) || data[f.key] == null) continue;
      const v = (raw as Record<string, unknown>)[f.key];
      if (typeof v === 'string' && v.length <= CHART_IMAGE_MAX && CHART_IMAGE.test(v)) out[f.key] = v;
    }
    return Object.keys(out).length ? out : null;
  }

  /** Attached documents must exist and belong to this patient (and the type must accept them). */
  private async checkAttachments(patientId: string, def: RecordTypeDef | undefined, ids?: string[]): Promise<string[]> {
    const list = [...new Set(ids ?? [])];
    if (!list.length) return [];
    if (!def?.attachments) throw new BadRequestException('This record type takes no attachments');
    if (list.length > 20) throw new BadRequestException('At most 20 attachments per record');
    const rows: Array<{ id: string }> = await this.dataSource.query(
      `SELECT id FROM medical_document WHERE id = ANY($1::uuid[]) AND patient_id = $2`,
      [list, patientId],
    );
    if (rows.length !== list.length) throw new BadRequestException('Unknown document for this patient');
    return list;
  }

  async printableForVisit(visitId: string, lang: 'fr' | 'en' | 'ar' = 'fr', patientId?: string) {
    if (!visitId) return [];
    const recs = await this.records.find({ where: { visitId, deletedAt: IsNull(), ...(patientId ? { patientId } : {}) }, order: { recordedOn: 'ASC', createdAt: 'ASC' } });
    if (!recs.length) return [];
    const patient = await this.patientCtx(recs[0].patientId);
    const epIds = [...new Set(recs.map((r) => r.episodeId).filter(Boolean))] as string[];
    const eps = epIds.length ? await this.episodes.find({ where: { id: In(epIds) } }) : [];
    const epById = new Map(eps.map((e) => [e.id, e]));
    const out: Array<{ title: string; context: string | null; rows: Array<{ label: string; value: string }>; flags: Array<{ level: string; label: string }> }> = [];
    for (const r of recs) {
      const def = getRecordType(r.recordType);
      if (!def || def.confidential) continue; // personal notes stay out of the report and the note
      const ep = r.episodeId ? epById.get(r.episodeId) ?? null : null;
      const view = this.recordView(r, patient, ep);
      const values = { ...view.data, ...view.computed };
      // in form order: each section's inputs, then the values computed from them
      const sectionIds = Object.keys(def.sections ?? {});
      const keys = [
        ...sectionIds.flatMap((sid) => [
          ...def.fields.filter((f) => f.section === sid).map((f) => f.key),
          ...(def.computed ?? []).filter((c) => c.section === sid).map((c) => c.key),
        ]),
        ...def.fields.filter((f) => !f.section || !sectionIds.includes(f.section)).map((f) => f.key),
        ...(def.computed ?? []).filter((c) => !c.section || !sectionIds.includes(c.section)).map((c) => c.key),
      ];
      const rows = keys
        .map((key) => ({
          label: (def.fields.find((f) => f.key === key)?.label ?? def.computed?.find((c) => c.key === key)?.label)?.[lang] ?? key,
          value: formatValue(def, key, values, lang),
        }))
        .filter((x) => x.value);
      const epView = ep ? this.episodeView(ep, patient) : null;
      const kind = ep ? getEpisodeKind(ep.kind) : null;
      const banner = epView?.banner?.[lang] ?? null;
      out.push({
        title: def.label[lang],
        context: kind ? [kind.label[lang], banner].filter(Boolean).join(' · ') : null,
        rows,
        flags: view.flags.map((f) => ({ level: f.level, label: f.label[lang] })),
      });
    }
    return out;
  }

  /**
   * A record ready for its PDF. The patient (or family) may only print the
   * record types handed to patients (glasses prescription, audiogram).
   */
  async printInput(patientId: string, id: string, opts: { patientView: boolean; readerModules?: SpecialtyModuleKey[] }) {
    const row = await this.records.findOne({ where: { id, patientId, deletedAt: IsNull() } });
    if (!row || !this.canSee(row.recordType, opts.patientView ? [] : opts.readerModules ?? [])) throw new NotFoundException('Record not found');
    const def = this.recordDef(row.recordType);
    if (opts.patientView && !def.printable) throw new ForbiddenException('This record is not a printable document');
    const episode = row.episodeId ? await this.episodes.findOne({ where: { id: row.episodeId } }) : null;
    const view = this.recordView(row, await this.patientCtx(patientId), episode);
    return {
      id: row.id,
      patientId,
      doctorId: row.doctorId,
      facilityId: row.facilityId,
      recordedOn: row.recordedOn,
      createdAt: row.createdAt,
      def,
      values: { ...view.data, ...view.computed },
      attachments: row.attachments ?? [],
      chartImages: await this.chartImagesOf(row.id),
    };
  }

  /** The record's 3D chart pictures (left out of every other read: they are heavy). */
  private async chartImagesOf(id: string): Promise<Record<string, string>> {
    const r = await this.records.findOne({ where: { id }, select: { id: true, chartImages: true } });
    return r?.chartImages ?? {};
  }

  // ─── Records ───────────────────────────────────────────────────────────────

  /**
   * A visit takes specialty records only while it is open: a completed,
   * cancelled or signed visit has its report (which prints these records)
   * frozen. The visit must also be this patient's.
   */
  private async assertVisitOpen(patientId: string, visitId: string | null | undefined) {
    if (!visitId) return;
    const [v] = await this.dataSource.query(
      `SELECT patient_id AS "patientId", status, signed_at AS "signedAt" FROM visit WHERE id = $1 AND deleted_at IS NULL`,
      [visitId],
    );
    if (!v || v.patientId !== patientId) throw new BadRequestException('Unknown visit for this patient');
    if (v.status === 'COMPLETED' || v.status === 'CANCELLED' || v.signedAt) {
      throw new ForbiddenException({ message: 'This visit is closed: start a new consultation to add or change records', code: 'VISIT_CLOSED' });
    }
  }

  private recordDef(key: string): RecordTypeDef {
    const def = getRecordType(key);
    if (!def) throw new BadRequestException('Unknown record type');
    return def;
  }

  private assertValid(fields: RecordTypeDef['fields'], input: any) {
    const { data, errors } = validateData(fields, input);
    if (errors.length) {
      // same shape as ValidationPipe: { field, errors: string[] }
      throw new BadRequestException({ message: 'Invalid values', errors: errors.map((e) => ({ field: e.field, errors: [e.message] })) });
    }
    if (!Object.keys(data).length) throw new BadRequestException('Fill in at least one value');
    return data;
  }

  async createRecord(
    patientId: string,
    actor: SpecialtyActor,
    dto: { recordType: string; data: any; recordedOn?: string; episodeId?: string; visitId?: string; attachments?: string[]; chartImages?: Record<string, string> },
  ) {
    const def = this.recordDef(dto.recordType);
    this.assertModule(actor, def.module);
    const data = this.assertValid(def.fields, dto.data);
    await this.assertVisitOpen(patientId, dto.visitId);
    const recordedOn = dto.recordedOn && DAY.test(dto.recordedOn) ? dto.recordedOn : today();

    let episode: SpecialtyEpisodeEntity | null = null;
    if (def.episodeKind) {
      episode = dto.episodeId
        ? await this.episodes.findOne({ where: { id: dto.episodeId, patientId, deletedAt: IsNull() } })
        : await this.episodes.findOne({ where: { patientId, kind: def.episodeKind, status: 'ACTIVE', deletedAt: IsNull() } });
      if (!episode || episode.kind !== def.episodeKind) {
        throw new BadRequestException('Start the follow-up first (no active episode)');
      }
    }

    const row = await this.records.save(
      this.records.create({
        patientId,
        recordType: def.key,
        specialtyKey: actor.specialtyKey,
        episodeId: episode?.id ?? null,
        visitId: dto.visitId ?? null,
        recordedOn,
        data,
        attachments: await this.checkAttachments(patientId, def, dto.attachments),
        chartImages: this.checkChartImages(def, data, dto.chartImages),
        facilityId: actor.facilityId,
        doctorId: actor.doctorId,
        recordedByUserId: actor.userId,
      }),
    );

    if (def.closesEpisode && episode && episode.status === 'ACTIVE') {
      await this.closeEpisode(patientId, episode.id, actor, { status: def.closesEpisode, endedOn: recordedOn });
      episode = await this.episodes.findOne({ where: { id: episode.id } });
    }
    return this.recordView(row, await this.patientCtx(patientId), episode);
  }

  async updateRecord(patientId: string, id: string, actor: SpecialtyActor, dto: { data?: any; recordedOn?: string; attachments?: string[]; chartImages?: Record<string, string> }) {
    const row = await this.records.findOne({ where: { id, patientId, deletedAt: IsNull() } });
    if (!row) throw new NotFoundException('Record not found');
    const def = this.recordDef(row.recordType);
    this.assertModule(actor, def.module);
    if (def.confidential && row.recordedByUserId !== actor.userId) throw new ForbiddenException('Only the author can change these notes');
    await this.assertVisitOpen(patientId, row.visitId);
    if (dto.data !== undefined) {
      row.data = this.assertValid(def.fields, dto.data);
      // pictures belong to the values they were taken from: new values without new pictures → none (the PDF draws 2D)
      row.chartImages = this.checkChartImages(def, row.data, dto.chartImages);
    } else if (dto.chartImages !== undefined) {
      row.chartImages = this.checkChartImages(def, row.data, dto.chartImages);
    }
    if (dto.recordedOn && DAY.test(dto.recordedOn)) row.recordedOn = dto.recordedOn;
    if (dto.attachments) row.attachments = await this.checkAttachments(patientId, getRecordType(row.recordType), dto.attachments);
    const saved = await this.records.save(row);
    const episode = saved.episodeId ? await this.episodes.findOne({ where: { id: saved.episodeId } }) : null;
    return this.recordView(saved, await this.patientCtx(patientId), episode);
  }

  /** Only the author removes a record (kept in the table, hidden). */
  async deleteRecord(patientId: string, id: string, actor: SpecialtyActor) {
    const row = await this.records.findOne({ where: { id, patientId, deletedAt: IsNull() } });
    if (!row) throw new NotFoundException('Record not found');
    if (row.recordedByUserId !== actor.userId) throw new ForbiddenException('Only the author can remove this record');
    await this.assertVisitOpen(patientId, row.visitId);
    row.deletedAt = new Date();
    await this.records.save(row);
    return { ok: true };
  }

  // ─── Patient diaries ───────────────────────────────────────────────────────

  private diaryDef(key: string) {
    const def = this.recordDef(key);
    if (!def.patientDiary) throw new ForbiddenException({ message: 'Patients only fill in their diaries', code: 'NOT_A_DIARY' });
    return def;
  }

  private diaryDay(day?: string) {
    if (!day) return today();
    // the patient's local day may be ahead of UTC: one day of slack
    const tomorrow = new Date(Date.now() + 86400000).toISOString().slice(0, 10);
    if (!DAY.test(day) || day > tomorrow) throw new BadRequestException({ message: 'The date cannot be in the future', code: 'DATE_IN_FUTURE' });
    return day;
  }

  /** The patient's own entries: diary types written without a doctor. */
  private async diaryRow(patientId: string, id: string) {
    const row = await this.records.findOne({ where: { id, patientId, deletedAt: IsNull() } });
    if (!row || !getRecordType(row.recordType)?.patientDiary || row.doctorId) throw new NotFoundException('Diary entry not found');
    return row;
  }

  /** A diary entry written by the patient (or a family member managing the account). */
  async createDiaryEntry(patientId: string, userId: string, dto: { recordType: string; data: any; recordedOn?: string }) {
    const def = this.diaryDef(dto.recordType);
    const row = await this.records.save(
      this.records.create({
        patientId,
        recordType: def.key,
        specialtyKey: null,
        episodeId: null,
        visitId: null,
        recordedOn: this.diaryDay(dto.recordedOn),
        data: this.assertValid(def.fields, dto.data),
        attachments: [],
        facilityId: null,
        doctorId: null,
        recordedByUserId: userId,
      }),
    );
    return this.recordView(row, await this.patientCtx(patientId), null);
  }

  async updateDiaryEntry(patientId: string, id: string, dto: { data?: any; recordedOn?: string }) {
    const row = await this.diaryRow(patientId, id);
    const def = this.recordDef(row.recordType);
    if (dto.data !== undefined) row.data = this.assertValid(def.fields, dto.data);
    if (dto.recordedOn) row.recordedOn = this.diaryDay(dto.recordedOn);
    return this.recordView(await this.records.save(row), await this.patientCtx(patientId), null);
  }

  async deleteDiaryEntry(patientId: string, id: string) {
    const row = await this.diaryRow(patientId, id);
    row.deletedAt = new Date();
    await this.records.save(row);
    return { ok: true };
  }

  // ─── Episodes ──────────────────────────────────────────────────────────────

  private episodeDef(kind: string): EpisodeKindDef {
    const def = getEpisodeKind(kind);
    if (!def) throw new BadRequestException('Unknown follow-up type');
    return def;
  }

  async createEpisode(patientId: string, actor: SpecialtyActor, dto: { kind: string; data: any; startedOn?: string }) {
    const def = this.episodeDef(dto.kind);
    this.assertModule(actor, def.module);
    const data = this.assertValid(def.fields, dto.data);
    const patient = await this.patientCtx(patientId);
    if (def.key === 'PREGNANCY' && patient.sex === 'M') throw new BadRequestException('Not applicable');
    const active = await this.episodes.findOne({ where: { patientId, kind: def.key, status: 'ACTIVE', deletedAt: IsNull() } });
    if (active) throw new BadRequestException('A follow-up of this type is already active');

    const row = this.episodes.create({
      patientId,
      kind: def.key,
      specialtyKey: actor.specialtyKey,
      status: 'ACTIVE',
      startedOn: dto.startedOn && DAY.test(dto.startedOn) ? dto.startedOn : ((def.startField && data[def.startField]) || today()),
      data,
      facilityId: actor.facilityId,
      doctorId: actor.doctorId,
      createdByUserId: actor.userId,
    });
    if (def.key === 'PREGNANCY') row.linkRef = await this.syncBookletPregnancy(patientId, actor, data, null);
    return this.episodeView(await this.episodes.save(row), patient);
  }

  async updateEpisode(patientId: string, id: string, actor: SpecialtyActor, dto: { data: any }) {
    const row = await this.episodes.findOne({ where: { id, patientId, deletedAt: IsNull() } });
    if (!row) throw new NotFoundException('Follow-up not found');
    const def = this.episodeDef(row.kind);
    this.assertModule(actor, def.module);
    row.data = this.assertValid(def.fields, dto.data);
    if (def.startField && row.data[def.startField]) row.startedOn = row.data[def.startField];
    if (row.kind === 'PREGNANCY') {
      row.linkRef = await this.syncBookletPregnancy(patientId, actor, row.data, row.linkRef);
    }
    return this.episodeView(await this.episodes.save(row), await this.patientCtx(patientId));
  }

  async closeEpisode(patientId: string, id: string, actor: SpecialtyActor, dto: { status: string; endedOn?: string }) {
    const row = await this.episodes.findOne({ where: { id, patientId, deletedAt: IsNull() } });
    if (!row) throw new NotFoundException('Follow-up not found');
    const def = this.episodeDef(row.kind);
    this.assertModule(actor, def.module);
    if (!def.closeStatuses.some((s) => s.value === dto.status)) throw new BadRequestException('Unknown outcome');
    row.status = dto.status;
    row.endedOn = dto.endedOn && DAY.test(dto.endedOn) ? dto.endedOn : today();
    const saved = await this.episodes.save(row);
    if (row.kind === 'PREGNANCY' && row.linkRef) {
      await this.booklet
        .savePregnancy(patientId, this.bookletActor(actor), {
          id: row.linkRef,
          status: dto.status === 'DELIVERED' ? 'DELIVERED' : 'ENDED',
          endedOn: row.endedOn,
          outcome: dto.status.slice(0, 20),
        })
        .catch((e) => this.logger.warn(`booklet pregnancy close: ${e?.message}`));
    }
    return this.episodeView(saved, await this.patientCtx(patientId));
  }

  // ─── Pregnancy ↔ health booklet ────────────────────────────────────────────

  private bookletActor(actor: SpecialtyActor) {
    return { userId: actor.userId, verified: true, source: 'DOCTOR' as const, doctorId: actor.doctorId, facilityId: actor.facilityId };
  }

  /** Keep the booklet's pregnancy (seen by the patient and the PREGNANCY program) in step. */
  private async syncBookletPregnancy(patientId: string, actor: SpecialtyActor, data: Record<string, any>, linkRef: string | null) {
    const lmpDate = effectiveLmp(data);
    if (!lmpDate) return linkRef;
    const payload = {
      lmpDate,
      edd: data.eddUs || undefined,
      gravida: data.gravida ?? undefined,
      para: data.para ?? undefined,
      riskNote: data.notes ?? undefined,
    };
    try {
      let id = linkRef;
      if (!id) {
        const [active] = await this.dataSource.query(
          `SELECT id FROM pregnancy WHERE patient_id = $1 AND status = 'ACTIVE' LIMIT 1`,
          [patientId],
        );
        id = active?.id ?? null;
      }
      const saved: any = await this.booklet.savePregnancy(patientId, this.bookletActor(actor), id ? { id, ...payload } : payload);
      return saved?.id ?? id;
    } catch (e: any) {
      this.logger.warn(`booklet pregnancy sync: ${e?.message}`);
      return linkRef;
    }
  }

  /** A pregnancy declared in the booklet (by the patient) appears as a follow-up for the doctor. */
  private async adoptBookletPregnancy(patientId: string, patient: PatientCtx) {
    if (patient.sex === 'M') return;
    const [preg] = await this.dataSource.query(
      `SELECT p.id, p.lmp_date, p.edd, p.gravida, p.para, p.recorded_by_user_id
         FROM pregnancy p
        WHERE p.patient_id = $1 AND p.status = 'ACTIVE'
          AND NOT EXISTS (SELECT 1 FROM specialty_episode e WHERE e.link_ref = p.id AND e.deleted_at IS NULL)
        LIMIT 1`,
      [patientId],
    );
    if (!preg) return;
    const hasActive = await this.episodes.findOne({ where: { patientId, kind: 'PREGNANCY', status: 'ACTIVE', deletedAt: IsNull() } });
    if (hasActive) return;
    const lmp = String(preg.lmp_date instanceof Date ? preg.lmp_date.toISOString() : preg.lmp_date).slice(0, 10);
    await this.episodes.save(
      this.episodes.create({
        patientId,
        kind: 'PREGNANCY',
        specialtyKey: null,
        status: 'ACTIVE',
        startedOn: lmp,
        data: {
          lmp,
          ...(preg.gravida != null ? { gravida: preg.gravida } : {}),
          ...(preg.para != null ? { para: preg.para } : {}),
        },
        linkRef: preg.id,
        createdByUserId: preg.recorded_by_user_id ?? '00000000-0000-0000-0000-000000000000',
      }),
    );
  }
}
