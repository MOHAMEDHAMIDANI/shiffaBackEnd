import { computeValues, evaluateFlags, serializeRecordType, validateData } from './engine';
import { EPISODE_KINDS, RECORD_TYPES, getEpisodeKind, getRecordType } from './index';
import { gaDays, hadlockEfw, robinsonGaDays } from './gynecology';
import { SPECIALTIES } from '../../catalog/specialties.data';
import type { ComputeContext } from './types';

const ctx = (over: Partial<ComputeContext> = {}): ComputeContext => ({
  recordedOn: '2026-06-01',
  patient: { sex: 'F', dateOfBirth: '1990-01-01' },
  episode: null,
  ...over,
});

describe('record type definitions', () => {
  const allModules = new Set(SPECIALTIES.flatMap((s) => s.modules));

  it('have unique keys, known modules, known episode kinds and valid sections/charts', () => {
    const keys = RECORD_TYPES.map((r) => r.key);
    expect(new Set(keys).size).toBe(keys.length);
    for (const r of RECORD_TYPES) {
      expect(allModules).toContain(r.module);
      if (r.episodeKind) expect(getEpisodeKind(r.episodeKind)).toBeDefined();
      const fieldKeys = new Set([...r.fields.map((f) => f.key), ...(r.computed ?? []).map((c) => c.key)]);
      expect(new Set(r.fields.map((f) => f.key)).size).toBe(r.fields.length);
      for (const f of r.fields) {
        if (f.section) expect(r.sections?.[f.section]).toBeDefined();
        if (f.showIf) expect(fieldKeys).toContain(f.showIf.field);
        expect(f.label.fr && f.label.en && f.label.ar).toBeTruthy();
      }
      for (const c of r.charts ?? []) {
        expect(fieldKeys).toContain(c.field);
        if (c.x && c.x !== 'date') expect(fieldKeys).toContain(c.x);
      }
      for (const s of serializeRecordType(r).summary) expect(fieldKeys).toContain(s);
    }
    for (const e of EPISODE_KINDS) expect(allModules).toContain(e.module);
  });
});

describe('validateData', () => {
  const def = getRecordType('ANTENATAL_VISIT')!;

  it('keeps known fields, coerces numbers and drops unknown keys', () => {
    const r = validateData(def.fields, { weightKg: '72,45', bpSys: 120, hacker: 'x', presentation: 'CEPHALIC' });
    expect(r.errors).toEqual([]);
    expect(r.data).toEqual({ weightKg: 72.5, bpSys: 120, presentation: 'CEPHALIC' });
  });

  it('rejects out-of-range values and invalid choices', () => {
    const r = validateData(def.fields, { bpSys: 400, presentation: 'SIDEWAYS' });
    expect(r.errors.map((e) => e.field).sort()).toEqual(['bpSys', 'presentation']);
  });

  it('enforces required fields and validates bilateral pairs', () => {
    expect(validateData(getRecordType('OBSTETRIC_US')!.fields, {}).errors[0].field).toBe('trimester');
    const us = getRecordType('GYN_US')!;
    const r = validateData(us.fields, { follicles: { right: 12, left: 'x' } });
    expect(r.data.follicles).toEqual({ right: 12 });
    expect(r.errors[0].field).toBe('follicles.left');
  });
});

describe('obstetric formulas', () => {
  it('gestational age from LMP, and from the dating scan when given', () => {
    expect(gaDays({ lmp: '2026-01-01' }, '2026-03-12')).toBe(70); // 10+0
    // Dating scan due date 2026-10-15 → effective LMP 2026-01-08
    expect(gaDays({ lmp: '2026-01-01', eddUs: '2026-10-15' }, '2026-03-12')).toBe(63);
  });

  it('Robinson CRL dating: 45 mm ≈ 11+3 weeks', () => {
    expect(robinsonGaDays(45)).toBe(78);
    expect(robinsonGaDays(150)).toBeNull();
  });

  it('Hadlock EFW at term-like biometry is in a plausible range', () => {
    // HC 330, AC 340, FL 72 mm → about 3.2–3.5 kg
    const efw = hadlockEfw(330, 340, 72)!;
    expect(efw).toBeGreaterThan(3100);
    expect(efw).toBeLessThan(3600);
    expect(hadlockEfw(330, undefined, 72)).toBeNull();
  });
});

describe('flags and computed values', () => {
  it('antenatal visit: preeclampsia and weight gain', () => {
    const def = getRecordType('ANTENATAL_VISIT')!;
    const data = { weightKg: 70, bpSys: 150, bpDia: 95, urineProtein: '2' };
    const c = ctx({ episode: { lmp: '2026-01-01', weightBefore: 62 } });
    const computed = computeValues(def.computed, data, c);
    expect(computed.weightGain).toBe(8);
    expect(computed.ga).toBe(151);
    const flags = evaluateFlags(def.flags, { ...data, ...computed }, c).map((f) => f.key);
    expect(flags).toEqual(expect.arrayContaining(['hta', 'preeclampsia']));
    expect(flags).not.toContain('severe_hta');
  });

  it('pregnancy labs: IADPSG gestational diabetes', () => {
    const def = getRecordType('PREGNANCY_LABS')!;
    const keys = (d: any) => evaluateFlags(def.flags, d, ctx()).map((f) => f.key);
    expect(keys({ ogttFasting: 0.92 })).toContain('gdm');
    expect(keys({ ogttFasting: 0.85, ogtt1h: 1.7, ogtt2h: 1.4 })).not.toContain('gdm');
  });

  it('pregnancy episode: due date, BMI and risk flags', () => {
    const def = getEpisodeKind('PREGNANCY')!;
    const data = { lmp: '2026-01-01', rh: 'NEG', weightBefore: 90, heightCm: 165, previousCesareans: 1 };
    const computed = computeValues(def.computed, data, ctx());
    expect(computed.edd).toBe('2026-10-08');
    expect(computed.bmi).toBe(33.1);
    const flags = evaluateFlags(def.flags, { ...data, ...computed }, ctx()).map((f) => f.key);
    expect(flags).toEqual(expect.arrayContaining(['rh_neg', 'uterine_scar', 'obesity']));
  });

  it('cervical screening: next due date and abnormal result', () => {
    const def = getRecordType('CERVICAL_SCREENING')!;
    expect(computeValues(def.computed, { result: 'NILM' }, ctx()).nextDue).toBe('2029-05-31');
    expect(evaluateFlags(def.flags, { result: 'HSIL' }, ctx()).map((f) => f.key)).toEqual(['high']);
  });
});
