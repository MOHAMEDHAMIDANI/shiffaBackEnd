import { BadRequestException, Injectable, Logger, NotFoundException, OnModuleInit } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { In, IsNull, Repository } from 'typeorm';
import { LAB_MASTER } from './seed/lab-master.data';
import { LabResultType, LabTestEntity } from './entity/lab-test.entity';
import { LabTestRangeEntity } from './entity/lab-test-range.entity';
import { LabPanelEntity } from './entity/lab-panel.entity';
import { LabCatalogItemEntity } from './entity/lab-catalog-item.entity';
import { formulaDependencies, normalizeTestName } from './lab-rules';

interface SeedRange {
  sex?: 'M' | 'F';
  ageMinDays?: number;
  ageMaxDays?: number;
  low?: number;
  high?: number;
  criticalLow?: number;
  criticalHigh?: number;
  text?: string;
}

export interface OwnRangeDto {
  sex?: 'MALE' | 'FEMALE' | null;
  ageMinDays?: number | null;
  ageMaxDays?: number | null;
  low?: number | string | null;
  high?: number | string | null;
  criticalLow?: number | string | null;
  criticalHigh?: number | string | null;
  text?: string | null;
}
export interface OwnTestDto {
  code: string;
  nameFr: string;
  nameEn?: string | null;
  nameAr?: string | null;
  synonyms?: string[];
  section: string;
  specimenType?: string;
  tube?: string;
  unit?: string | null;
  resultType: 'NUMERIC' | 'TEXT' | 'CHOICE';
  choices?: Array<{ value: string; abnormal?: boolean }>;
  decimals?: number;
  fasting?: boolean;
  tatHours?: number;
  price?: number;
  active?: boolean;
  ranges?: OwnRangeDto[];
}

export interface ExpandedTest {
  test: LabTestEntity;
  panelId: string | null;
  catalogItemId: string | null;
  price: number;
}

/**
 * Master catalog (shared by every lab, seeded from lab-master.json) and each
 * lab's own catalog: what it offers and at what price.
 */
@Injectable()
export class LabCatalogService implements OnModuleInit {
  private readonly logger = new Logger(LabCatalogService.name);

  constructor(
    @InjectRepository(LabTestEntity) private readonly tests: Repository<LabTestEntity>,
    @InjectRepository(LabTestRangeEntity) private readonly ranges: Repository<LabTestRangeEntity>,
    @InjectRepository(LabPanelEntity) private readonly panels: Repository<LabPanelEntity>,
    @InjectRepository(LabCatalogItemEntity) private readonly items: Repository<LabCatalogItemEntity>,
  ) {}

  async onModuleInit() {
    try {
      await this.seedMaster();
    } catch (e: any) {
      // Tables missing before the migration ran: the app still starts.
      this.logger.warn(`Lab master catalog not seeded: ${e?.message}`);
    }
    try {
      // Lab orders sent to a partner lab used to be tagged SHIFFA_RADIOLOGY.
      // Done here (idempotent) because the enum value cannot be used in the
      // migration transaction that adds it.
      await this.tests.query(
        `UPDATE ancillary_order SET destination_mode = 'SHIFFA_LAB'
          WHERE type = 'LAB' AND destination_mode::text = 'SHIFFA_RADIOLOGY'`,
      );
    } catch (e: any) {
      this.logger.warn(`Lab order re-label skipped: ${e?.message}`);
    }
  }

  /**
   * Idempotent: inserts new tests / panels and refreshes master fields and
   * master ranges by code. A lab's own ranges (clinic_id set) are never touched.
   */
  async seedMaster() {
    const data: any = LAB_MASTER;
    let sort = 0;
    for (const t of data.tests as any[]) {
      sort += 10;
      let row = await this.tests.findOne({ where: { code: t.code, clinicId: IsNull() } });
      const fields: Partial<LabTestEntity> = {
        code: t.code,
        loincCode: t.loinc ?? null,
        nameFr: t.fr,
        nameEn: t.en ?? null,
        nameAr: t.ar ?? null,
        synonyms: t.synonyms ?? [],
        section: t.section,
        specimenType: t.specimen ?? 'BLOOD',
        tube: t.tube ?? 'SEC',
        unit: t.unit ?? null,
        resultType: t.resultType ?? 'NUMERIC',
        choices: t.choices ?? null,
        formula: t.formula ?? null,
        decimals: t.decimals ?? 2,
        fasting: !!t.fasting,
        tatHours: t.tat ?? 24,
        deltaPct: t.deltaPct != null ? String(t.deltaPct) : null,
        sort,
      };
      row = row ? Object.assign(row, fields) : this.tests.create(fields);
      row = await this.tests.save(row);
      await this.ranges.delete({ testId: row.id, clinicId: IsNull() });
      const rs: SeedRange[] = t.ranges ?? [];
      if (rs.length) {
        await this.ranges.save(
          rs.map((r) =>
            this.ranges.create({
              testId: row!.id,
              clinicId: null,
              sex: r.sex ?? null,
              ageMinDays: r.ageMinDays ?? null,
              ageMaxDays: r.ageMaxDays ?? null,
              low: r.low != null ? String(r.low) : null,
              high: r.high != null ? String(r.high) : null,
              criticalLow: r.criticalLow != null ? String(r.criticalLow) : null,
              criticalHigh: r.criticalHigh != null ? String(r.criticalHigh) : null,
              text: r.text ?? null,
            }),
          ),
        );
      }
    }
    sort = 0;
    for (const p of data.panels as any[]) {
      sort += 10;
      const row = (await this.panels.findOne({ where: { code: p.code } })) ?? this.panels.create({ code: p.code });
      Object.assign(row, {
        nameFr: p.fr,
        nameEn: p.en ?? null,
        nameAr: p.ar ?? null,
        synonyms: p.synonyms ?? [],
        section: p.section,
        testCodes: p.tests,
        sort,
      });
      await this.panels.save(row);
    }
    this.logger.log(`Lab master catalog: ${data.tests.length} tests, ${data.panels.length} panels`);
  }

  // ─── Master ────────────────────────────────────────────────────────────────

  /** Shared master tests and panels; with a lab id, that lab's own tests come too. */
  async master(clinicId?: string) {
    const [tests, panels] = await Promise.all([
      this.tests.find({
        where: clinicId ? [{ active: true, clinicId: IsNull() }, { active: true, clinicId }] : { active: true, clinicId: IsNull() },
        relations: ['ranges'],
        order: { sort: 'ASC' },
      }),
      this.panels.find({ where: { active: true }, order: { sort: 'ASC' } }),
    ]);
    return {
      tests: tests.map((t) => ({ ...t, own: !!t.clinicId, ranges: (t.ranges ?? []).filter((r) => !r.clinicId || r.clinicId === clinicId) })),
      panels,
    };
  }

  // ─── A lab's catalog ───────────────────────────────────────────────────────

  async list(clinicId: string, includeInactive = false) {
    const rows = await this.items.find({
      where: includeInactive ? { clinicId } : { clinicId, active: true },
      relations: ['test', 'panel'],
    });
    return rows
      .map((r) => this.view(r))
      .sort((a, b) => a.section.localeCompare(b.section) || a.name.localeCompare(b.name));
  }

  private view(r: LabCatalogItemEntity) {
    const src: any = r.test ?? r.panel;
    return {
      id: r.id,
      kind: r.testId ? 'TEST' : 'PANEL',
      testId: r.testId,
      panelId: r.panelId,
      code: src?.code,
      name: src?.nameFr,
      nameEn: src?.nameEn,
      nameAr: src?.nameAr,
      section: src?.section ?? '',
      tube: r.test?.tube ?? null,
      fasting: r.test?.fasting ?? false,
      testCodes: r.panel?.testCodes ?? null,
      price: Number(r.price),
      tatHours: r.tatHours ?? r.test?.tatHours ?? null,
      outsourced: r.outsourced,
      active: r.active,
    };
  }

  /** Offer master tests / panels (upsert; reactivates removed ones). */
  async enable(
    clinicId: string,
    entries: Array<{ testId?: string; panelId?: string; price?: number }>,
  ) {
    for (const e of entries) {
      if (!!e.testId === !!e.panelId) throw new BadRequestException('Give a test or a panel');
      if (e.testId) {
        const test = await this.tests.findOne({ where: { id: e.testId } });
        if (!test || (test.clinicId && test.clinicId !== clinicId)) throw new NotFoundException('Test not found');
      }
      const where: any = e.testId ? { clinicId, testId: e.testId } : { clinicId, panelId: e.panelId };
      const row =
        (await this.items.findOne({ where })) ??
        this.items.create({ clinicId, testId: e.testId ?? null, panelId: e.panelId ?? null });
      row.active = true;
      if (e.price != null) row.price = String(Math.max(0, Number(e.price) || 0));
      await this.items.save(row);
    }
    return this.list(clinicId, true);
  }

  /** One click: offer every master test and panel at price 0 (prices set later). */
  async enableAll(clinicId: string) {
    const { tests, panels } = await this.master(clinicId);
    const existing = await this.items.find({ where: { clinicId } });
    const hasTest = new Set(existing.map((i) => i.testId).filter(Boolean));
    const hasPanel = new Set(existing.map((i) => i.panelId).filter(Boolean));
    const fresh = [
      ...tests.filter((t) => !hasTest.has(t.id)).map((t) => this.items.create({ clinicId, testId: t.id })),
      ...panels.filter((p) => !hasPanel.has(p.id)).map((p) => this.items.create({ clinicId, panelId: p.id })),
    ];
    if (fresh.length) await this.items.save(fresh);
    return this.list(clinicId, true);
  }

  async update(
    clinicId: string,
    id: string,
    dto: { price?: number; tatHours?: number | null; outsourced?: boolean; active?: boolean },
  ) {
    const row = await this.items.findOne({ where: { id, clinicId }, relations: ['test', 'panel'] });
    if (!row) throw new NotFoundException('Catalog item not found');
    if (dto.price != null) row.price = String(Math.max(0, Number(dto.price) || 0));
    if (dto.tatHours !== undefined) row.tatHours = dto.tatHours == null ? null : Math.max(0, Math.round(dto.tatHours));
    if (dto.outsourced != null) row.outsourced = !!dto.outsourced;
    if (dto.active != null) row.active = !!dto.active;
    return this.view(await this.items.save(row));
  }

  /**
   * Suggest catalog entries for the doctor's free-text tests ("NFS",
   * "glycémie à jeun"…): exact code, then name / synonym containment.
   */
  async suggest(clinicId: string, requested: string[]) {
    const catalog = await this.list(clinicId);
    const all = await this.items.find({ where: { clinicId, active: true }, relations: ['test', 'panel'] });
    const keys = new Map<string, string[]>();
    for (const r of all) {
      const src: any = r.test ?? r.panel;
      keys.set(
        r.id,
        [src?.code, src?.nameFr, src?.nameEn, ...(src?.synonyms ?? [])].filter(Boolean).map(normalizeTestName),
      );
    }
    return requested.map((text) => {
      const q = normalizeTestName(text);
      const hit =
        catalog.find((c) => normalizeTestName(c.code) === q) ??
        catalog.find((c) => (keys.get(c.id) ?? []).some((k) => k === q)) ??
        catalog.find((c) => (keys.get(c.id) ?? []).some((k) => k.length > 2 && (q.includes(k) || k.includes(q))));
      return { requested: text, match: hit ?? null };
    });
  }

  /**
   * Turn chosen catalog items into individual tests: panels are expanded and
   * calculated tests pull in what they need (DFG → créatinine). The price
   * sits on the first test of each catalog item.
   */
  async expand(clinicId: string, catalogItemIds: string[]): Promise<ExpandedTest[]> {
    if (!catalogItemIds?.length) throw new BadRequestException('Choose at least one test');
    const rows = await this.items.find({
      where: { id: In(catalogItemIds), clinicId, active: true },
      relations: ['test', 'panel'],
    });
    if (rows.length !== new Set(catalogItemIds).size) throw new BadRequestException('Unknown test in this lab');

    const out = new Map<string, ExpandedTest>();
    // Master tests + this lab's own (another lab's custom codes never leak in).
    const allTests = await this.tests.find({ where: [{ active: true, clinicId: IsNull() }, { active: true, clinicId }] });
    const byCode = new Map(allTests.map((t) => [t.code, t]));
    const add = (t: LabTestEntity | undefined, panelId: string | null, itemId: string | null, price: number) => {
      if (!t || out.has(t.id)) return;
      out.set(t.id, { test: t, panelId, catalogItemId: itemId, price });
      for (const dep of formulaDependencies(t.formula)) add(byCode.get(dep), panelId, null, 0);
    };
    for (const r of rows) {
      const price = Number(r.price) || 0;
      if (r.test) add(r.test, null, r.id, price);
      else if (r.panel) r.panel.testCodes.forEach((code, i) => add(byCode.get(code), r.panel!.id, r.id, i === 0 ? price : 0));
    }
    return [...out.values()];
  }

  // ─── A lab's own tests and reference ranges ───────────────────────────────

  /** Create a test the master catalog does not have, offered right away at its price. */
  async createOwnTest(clinicId: string, dto: OwnTestDto) {
    const code = dto.code.trim().toUpperCase();
    const taken = await this.tests.findOne({ where: [{ code, clinicId: IsNull() }, { code, clinicId }] });
    if (taken) throw new BadRequestException('This code is already used in the catalog');
    const test = await this.tests.save(this.tests.create({ ...this.ownTestFields(dto), code, clinicId }));
    await this.replaceRanges(clinicId, test.id, dto.ranges ?? []);
    await this.items.save(this.items.create({ clinicId, testId: test.id, price: String(Math.max(0, Number(dto.price) || 0)), active: true }));
    return this.master(clinicId).then((m) => m.tests.find((t) => t.id === test.id));
  }

  async updateOwnTest(clinicId: string, testId: string, dto: Partial<OwnTestDto>) {
    const test = await this.tests.findOne({ where: { id: testId, clinicId } });
    if (!test) throw new NotFoundException('Only the lab own tests can be edited');
    Object.assign(test, this.ownTestFields({ ...test, ...dto } as OwnTestDto));
    await this.tests.save(test);
    if (dto.ranges) await this.replaceRanges(clinicId, test.id, dto.ranges);
    return this.master(clinicId).then((m) => m.tests.find((t) => t.id === test.id));
  }

  /**
   * The lab's own reference ranges for a test (its analyser / method). They win over the
   * master ranges for that lab; an empty list goes back to the master ranges.
   */
  async replaceRanges(clinicId: string, testId: string, ranges: OwnRangeDto[]) {
    const test = await this.tests.findOne({ where: { id: testId } });
    if (!test || (test.clinicId && test.clinicId !== clinicId)) throw new NotFoundException('Test not found');
    await this.ranges.delete({ testId, clinicId });
    const num = (v: any) => (v === null || v === undefined || v === '' ? null : String(Number(v)));
    if (ranges.length) {
      await this.ranges.save(
        ranges.map((r) =>
          this.ranges.create({
            testId,
            clinicId,
            sex: r.sex === 'MALE' ? 'M' : r.sex === 'FEMALE' ? 'F' : null,
            ageMinDays: r.ageMinDays ?? null,
            ageMaxDays: r.ageMaxDays ?? null,
            low: num(r.low),
            high: num(r.high),
            criticalLow: num(r.criticalLow),
            criticalHigh: num(r.criticalHigh),
            text: r.text?.trim() || null,
          }),
        ),
      );
    }
    return this.ranges.find({ where: { testId, clinicId } });
  }

  private ownTestFields(dto: OwnTestDto): Partial<LabTestEntity> {
    const resultType = (['NUMERIC', 'TEXT', 'CHOICE'].includes(dto.resultType) ? dto.resultType : 'NUMERIC') as LabResultType;
    return {
      nameFr: dto.nameFr.trim(),
      nameEn: dto.nameEn?.trim() || null,
      nameAr: dto.nameAr?.trim() || null,
      synonyms: (dto.synonyms ?? []).map((x) => x.trim()).filter(Boolean),
      section: dto.section,
      specimenType: dto.specimenType || 'BLOOD',
      tube: dto.tube || 'SEC',
      unit: dto.unit?.trim() || null,
      resultType,
      choices: resultType === 'CHOICE' ? (dto.choices ?? []).filter((c) => c?.value?.trim()) : null,
      formula: null,
      decimals: Math.min(4, Math.max(0, Number(dto.decimals ?? 2))),
      fasting: !!dto.fasting,
      tatHours: Math.max(1, Number(dto.tatHours ?? 24)),
      active: dto.active ?? true,
    };
  }

  /** Master + the lab's own ranges for some tests, keyed by test id. */
  async rangesFor(testIds: string[], clinicId: string) {
    if (!testIds.length) return new Map<string, LabTestRangeEntity[]>();
    const rows = await this.ranges
      .createQueryBuilder('r')
      .where('r.testId IN (:...ids)', { ids: testIds })
      .andWhere('(r.clinicId IS NULL OR r.clinicId = :clinicId)', { clinicId })
      .getMany();
    const map = new Map<string, LabTestRangeEntity[]>();
    for (const r of rows) map.set(r.testId, [...(map.get(r.testId) ?? []), r]);
    return map;
  }
}
