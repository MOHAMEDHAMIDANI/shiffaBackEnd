import { computeValues, evaluateFlags, formatValue, jointName, validateData } from './engine';
import { cdaiCategory, das28Category, das28Crp, das28Esr } from './msk';
import { copdGroup } from './lung';
import { fib4 } from './gi';
import { kdigoRisk } from './kidney';
import { bsaMosteller } from './oncology';
import { getRecordType } from './index';
import { bpGrade, cha2ds2vasc, hasBled, qtcBazett, qtcFridericia } from './cardiology';
import { ckdEpi2021, ckdStage, tiradsLevel, tiradsPoints } from './endocrinology';
import { ageMonths } from './pediatrics';
import type { ComputeContext } from './types';

const ctx = (over: Partial<ComputeContext> = {}): ComputeContext => ({
  recordedOn: '2026-06-01',
  patient: { sex: 'F', dateOfBirth: '1950-01-01' },
  episode: null,
  ...over,
});

/** Run a record type like the service does: validate, compute, flag. */
function run(type: string, input: Record<string, any>, c = ctx()) {
  const def = getRecordType(type)!;
  const { data, errors } = validateData(def.fields, input);
  const computed = computeValues(def.computed, data, c);
  const flags = evaluateFlags(def.flags, { ...data, ...computed }, c).map((f) => f.key);
  return { data, errors, computed, flags };
}

describe('cardiology formulas', () => {
  it('QTc: equals QT at 60/min, Bazett over-corrects at fast rates', () => {
    expect(qtcBazett(400, 60)).toBe(400);
    expect(qtcFridericia(400, 60)).toBe(400);
    expect(qtcBazett(400, 100)).toBe(516); // 400 / √0.6
    expect(qtcFridericia(400, 100)).toBe(474); // 400 / ∛0.6
    expect(qtcBazett(undefined, 80)).toBeNull();
  });

  it('BP grades (ESC/ESH)', () => {
    expect(bpGrade(120, 80)).toBe(0);
    expect(bpGrade(142, 85)).toBe(1);
    expect(bpGrade(150, 101)).toBe(2);
    expect(bpGrade(185, 90)).toBe(3);
  });

  it('CHA₂DS₂-VASc and HAS-BLED', () => {
    expect(cha2ds2vasc(['HTN'], 76, 'F')).toBe(4); // HTN 1 + age ≥ 75 2 + female 1
    expect(cha2ds2vasc(['STROKE', 'DIABETES'], 66, 'M')).toBe(4);
    expect(cha2ds2vasc([], 40, 'M')).toBe(0);
    expect(hasBled(['HTN_UNCONTROLLED', 'DRUGS'], 70)).toBe(3);
    expect(hasBled([], 60)).toBe(0);
  });

  it('AF_RISK takes age and sex from the patient file', () => {
    const r = run('AF_RISK', { strokeCriteria: ['HTN'], bleedingCriteria: ['DRUGS'] });
    expect(r.computed.cha2ds2vasc).toBe(4); // born 1950, female
    expect(r.computed.hasBled).toBe(2);
    expect(r.flags).toContain('anticoag');
  });

  it('ECG flags a long QTc and ST elevation', () => {
    const r = run('ECG', { rhythm: 'SINUS', hr: 100, qt: 420, findings: ['ST_ELEVATION'] });
    expect(r.computed.qtcFridericia).toBe(498);
    expect(r.flags).toEqual(expect.arrayContaining(['stemi', 'qtc_long']));
    expect(r.flags).not.toContain('qtc_500');
  });

  it('INR outside the target', () => {
    expect(run('INR_CHECK', { drug: 'WARFARIN', inr: 2.4 }).computed.inRange).toBe('IN');
    expect(run('INR_CHECK', { drug: 'WARFARIN', inr: 1.6 }).flags).toContain('inr_low');
    expect(run('INR_CHECK', { drug: 'WARFARIN', inr: 5.2 }).flags).toEqual(['inr_danger']);
    expect(run('INR_CHECK', { drug: 'WARFARIN', inr: 3.2, targetMin: 2.5, targetMax: 3.5 }).computed.inRange).toBe('IN');
  });

  it('rejects out-of-range values', () => {
    expect(run('BP_FOLLOWUP', { bpSys: 400, bpDia: 80 }).errors.map((e) => e.field)).toContain('bpSys');
  });
});

describe('endocrinology formulas', () => {
  it('eGFR CKD-EPI 2021 (creatinine in mg/L)', () => {
    expect(ckdEpi2021(10, 50, 'F')).toBe(69); // 1.0 mg/dL
    expect(ckdEpi2021(10, 60, 'M')).toBe(86);
    expect(ckdEpi2021(10, null, 'M')).toBeNull();
    expect(ckdStage(69)).toBe('G2');
    expect(ckdStage(25)).toBe('G4');
  });

  it('annual check: stage with albuminuria and a high-risk foot', () => {
    const r = run('DIABETES_ANNUAL', { creatinine: 20, uacr: 120, monofilament: 'ABNORMAL', pulses: 'WEAK' });
    // born 1950 → 76 on 2026-06-01, female, 2.0 mg/dL
    expect(r.computed.egfr).toBeLessThan(30);
    expect(String(r.computed.ckdStage)).toMatch(/^G4 A2$/);
    expect(r.computed.footRisk).toBe('HIGH');
    expect(r.flags).toEqual(expect.arrayContaining(['egfr_low', 'uacr_a2', 'foot_high', 'fundus_due']));
  });

  it('TI-RADS points, level and FNA advice', () => {
    const solidHypo = { composition: 'SOLID', echogenicity: 'HYPO', shape: 'WIDER', margin: 'SMOOTH', foci: ['NONE'] };
    expect(tiradsPoints(solidHypo)).toBe(4);
    expect(tiradsLevel(4)).toBe(4);
    expect(tiradsLevel(tiradsPoints({ ...solidHypo, foci: ['PUNCTATE'] }))).toBe(5);
    expect(tiradsLevel(tiradsPoints({ composition: 'SPONGIFORM', echogenicity: 'HYPER_ISO', shape: 'WIDER', margin: 'SMOOTH' }))).toBe(1);
    expect(run('THYROID_US', { ...solidHypo, sizeMm: 16 }).flags).toContain('fna');
    expect(run('THYROID_US', { ...solidHypo, sizeMm: 12 }).flags).not.toContain('fna');
    expect(run('THYROID_US', { ...solidHypo, sizeMm: 12 }).computed.tirads).toBe('TR4');
  });

  it('diabetes visit: BMI and HbA1c flags; insulin dose kept', () => {
    const r = run('DIABETES_VISIT', { hba1c: 9.5, weightKg: 92, heightCm: 170, treatment: ['METFORMIN', 'INSULIN_BASAL'], insulinUnits: 20 });
    expect(r.computed.bmi).toBe(31.8);
    expect(r.flags).toEqual(expect.arrayContaining(['hba1c_high', 'obesity']));
    expect(r.data.insulinUnits).toBe(20);
  });
});

describe('pediatrics', () => {
  it('age in months', () => {
    expect(ageMonths('2025-06-01', '2026-06-01')).toBe(12);
    expect(ageMonths('2026-05-01', '2026-06-01')).toBe(1);
    expect(ageMonths(null, '2026-06-01')).toBeNull();
  });

  it('newborn flags', () => {
    const r = run('NEWBORN', { gaWeeks: 31, birthWeight: 1600, apgar5: 6, vitaminK: true });
    expect(r.flags).toEqual(expect.arrayContaining(['preterm', 'very_preterm', 'lbw', 'apgar']));
    expect(r.flags).not.toContain('no_vitk');
    expect(r.computed.termClass).toBe('VERY');
  });

  it('development: regression is urgent, other red flags warn', () => {
    const c = ctx({ patient: { sex: 'M', dateOfBirth: '2024-06-01' } });
    const r = run('DEVELOPMENT_CHECK', { redFlags: ['REGRESSION', 'NO_WORDS_16M'], language: 'DELAYED' }, c);
    expect(r.computed.ageMonths).toBe(24);
    expect(r.flags).toEqual(expect.arrayContaining(['regression', 'red_flags', 'delay']));
  });
});

describe('ophthalmology', () => {
  it('spherical equivalent and refraction flags', () => {
    const { sphericalEquivalent } = require('./ophthalmology');
    expect(sphericalEquivalent(-2, -1)).toBe(-2.5);
    expect(sphericalEquivalent(1.25, undefined)).toBe(1.25);
    const r = run('REFRACTION', { sphere: { right: -6.5, left: -5.25 }, cylinder: { right: -1, left: -0.5 }, axis: { right: 180 } });
    expect(r.computed.seRight).toBe(-7);
    expect(r.computed.seLeft).toBe(-5.5);
    expect(sphericalEquivalent(-2.25, -0.75)).toBe(-2.625);
    expect(r.flags).toEqual(expect.arrayContaining(['axis_missing', 'high_myopia']));
    expect(r.flags).not.toContain('quarter');
    expect(run('REFRACTION', { sphere: { right: -1.3 } }).flags).toContain('quarter');
  });

  it('eye exam: pressure, asymmetry, cupping, low vision', () => {
    const r = run('EYE_EXAM', { iop: { right: 24, left: 17 }, cdRatio: { right: 0.7, left: 0.4 }, vaCorrected: { right: 2, left: 3 } });
    expect(r.flags).toEqual(expect.arrayContaining(['iop_high', 'iop_gap', 'cd', 'low_vision']));
    expect(r.flags).not.toContain('iop_very_high');
  });

  it('glaucoma: above target', () => {
    expect(run('GLAUCOMA_FOLLOWUP', { iop: { right: 19, left: 16 }, targetIop: 17 }).flags).toContain('above_target');
    expect(run('GLAUCOMA_FOLLOWUP', { iop: { right: 15, left: 16 }, targetIop: 17 }).flags).not.toContain('above_target');
  });
});

describe('dermatology', () => {
  it('PASI', () => {
    const { pasi } = require('./dermatology');
    // head: 0.1 × (2+2+1) × 2 = 1 ; upper 0.2 × 3 × 1 = 0.6 ; trunk 0.3 × 6 × 3 = 5.4 ; lower 0.4 × 9 × 4 = 14.4 → 21.4
    const d = {
      headErythema: 2, headInduration: 2, headScaling: 1, headArea: 2,
      upperErythema: 1, upperInduration: 1, upperScaling: 1, upperArea: 1,
      trunkErythema: 2, trunkInduration: 2, trunkScaling: 2, trunkArea: 3,
      lowerErythema: 3, lowerInduration: 3, lowerScaling: 3, lowerArea: 4,
    };
    expect(pasi(d)).toBe(21.4);
    expect(pasi({ ...d, lowerArea: undefined })).toBeNull();
    // through the record type: area options are text codes
    const r = run('PSORIASIS_PASI', Object.fromEntries(Object.entries(d).map(([k, v]) => [k, k.endsWith('Area') ? String(v) : v])));
    expect(r.computed.pasi).toBe(21.4);
    expect(r.flags).toContain('severe');
  });

  it('SCORAD', () => {
    const { scorad } = require('./dermatology');
    // 40/5 + 7×9/2 + (6+4) = 8 + 31.5 + 10 = 49.5
    const d = { extent: 40, erythema: 2, edema: 2, oozing: 1, excoriation: 2, lichenification: 1, dryness: 1, itch: 6, sleepLoss: 4 };
    expect(scorad(d)).toBe(49.5);
    expect(run('ECZEMA_SCORAD', d).computed.severity).toBe('MODERATE');
    expect(run('ECZEMA_SCORAD', { ...d, extent: 60 }).computed.severity).toBe('SEVERE');
  });

  it('lesion flags', () => {
    const r = run('SKIN_LESION', { site: 'BACK', abcde: ['A', 'C', 'E'], sizeMm: 7 });
    expect(r.computed.abcdeCount).toBe(3);
    expect(r.flags).toEqual(expect.arrayContaining(['evolving', 'abcde']));
  });
});

describe('ENT', () => {
  const ears = (r: number, l: number) => ({ right: r, left: l });
  const audio = {
    air250: ears(20, 10), air500: ears(30, 10), air1000: ears(40, 15), air2000: ears(50, 15), air4000: ears(60, 20), air8000: ears(70, 25),
    bone500: ears(10, 10), bone1000: ears(15, 10), bone2000: ears(20, 15), bone4000: ears(25, 20),
  };

  it('pure-tone average, WHO grade, asymmetry and conductive component', () => {
    const { whoGrade } = require('./ent');
    expect(whoGrade(19.9)).toBe('NORMAL');
    expect(whoGrade(35)).toBe('MODERATE');
    expect(whoGrade(95)).toBe('COMPLETE');
    const r = run('AUDIOGRAM', audio);
    expect(r.computed.ptaRight).toBe(45); // (30+40+50+60)/4
    expect(r.computed.ptaLeft).toBe(15);
    expect(r.computed.gradeRight).toBe('MODERATE');
    expect(r.computed.gradeLeft).toBe('NORMAL');
    // right air 45 vs bone 17.5 → gap 27.5
    expect(r.flags).toEqual(expect.arrayContaining(['asymmetric', 'conductive']));
    expect(r.flags).not.toContain('aid'); // left ear is normal
  });

  it('tympanometry type B', () => {
    expect(run('TYMPANOMETRY', { type: { right: 'B', left: 'A' } }).flags).toEqual(['effusion']);
  });
});

describe('"all normal" presets', () => {
  const { RECORD_TYPES } = require('./index');
  const { normalPreset, resolvePreset } = require('./engine');

  it('every preset is valid input for its record type, in every language', () => {
    for (const def of RECORD_TYPES) {
      const preset = normalPreset(def);
      if (!preset) continue;
      for (const lang of ['fr', 'en', 'ar']) {
        // a preset fills part of the exam: measured values (required ones too) stay for the doctor
        const errors = validateData(def.fields, resolvePreset(preset, lang)).errors.filter((e: any) => e.message !== 'is required');
        expect({ type: def.key, lang, errors }).toEqual({ type: def.key, lang, errors: [] });
      }
    }
  });

  it('is built from NORMAL options and the explicit values', () => {
    const eye = normalPreset(getRecordType('EYE_EXAM')!);
    expect(eye.lens).toEqual({ right: 'CLEAR', left: 'CLEAR' });
    const ent = normalPreset(getRecordType('ENT_EXAM')!);
    expect(ent.otoscopy).toEqual({ right: 'NORMAL', left: 'NORMAL' });
    expect(ent.nose).toEqual(['NORMAL']);
    expect(resolvePreset(ent, 'en').conclusion).toBe('Normal ENT exam.');
    expect(normalPreset(getRecordType('REFRACTION')!)).toBeNull();
  });
});

describe('body map spot', () => {
  const def = getRecordType('SKIN_LESION')!;
  it('keeps a valid spot, rounded', () => {
    const { data, errors } = validateData(def.fields, { site: 'BACK', location: { view: 'back', x: 41.234, y: 30 } });
    expect(errors).toEqual([]);
    expect(data.location).toEqual({ view: 'back', x: 41.2, y: 30 });
  });
  it('keeps the 3D point of a spot placed on the 3D body', () => {
    const { data } = validateData(def.fields, { site: 'BACK', location: { view: 'back', x: 41, y: 30, p3: [-120.04, 1300, -80], n3: [0, 0, -1] } });
    expect(data.location).toEqual({ view: 'back', x: 41, y: 30, p3: [-120, 1300, -80], n3: [0, 0, -1] });
    expect(validateData(def.fields, { site: 'BACK', location: { view: 'back', x: 41, y: 30, p3: [0, 9e9, 0] } }).data.location).toEqual({ view: 'back', x: 41, y: 30 });
  });
  it('refuses an unknown view or a spot off the drawing', () => {
    expect(validateData(def.fields, { site: 'BACK', location: { view: 'side', x: 1, y: 1 } }).errors[0].field).toBe('location');
    expect(validateData(def.fields, { site: 'BACK', location: { view: 'front', x: 120, y: 1 } }).errors[0].field).toBe('location');
  });
});

describe('marks drawn on a picture (eye, fundus, eardrum)', () => {
  const def = getRecordType('EYE_EXAM')!;
  const { formatValue } = require('./engine');
  it('keeps valid marks and prints them per side', () => {
    const { data, errors } = validateData(def.fields, {
      fundusMarks: [{ side: 'right', x: 30, y: 40.26, note: 'Hémorragie en flammèche' }, { side: 'left', x: 50, y: 50, note: '' }],
    });
    expect(errors).toEqual([]);
    expect(data.fundusMarks[0]).toEqual({ side: 'right', x: 30, y: 40.3, note: 'Hémorragie en flammèche' });
    expect(formatValue(def, 'fundusMarks', data, 'fr')).toBe('OD : Hémorragie en flammèche · OG : 1 repère(s)');
  });
  it('keeps a 3D position and normal when well formed, drops it otherwise', () => {
    const { data, errors } = validateData(def.fields, {
      fundusMarks: [
        { side: 'right', x: 30, y: 40, note: '', p3: [1.234, -5, 10.06], n3: [0, 0.70711, -0.70711], extra: 1 },
        { side: 'left', x: 50, y: 50, note: '', p3: [1, 2], n3: [0, 0, 1] },
        { side: 'left', x: 50, y: 50, note: '', p3: [1, 2, 3], n3: [0, 9, 1] },
        { side: 'left', x: 50, y: 50, note: '', p3: [1, 'x', 3] },
      ],
    });
    expect(errors).toEqual([]);
    expect(data.fundusMarks[0]).toEqual({ side: 'right', x: 30, y: 40, note: '', p3: [1.2, -5, 10.1], n3: [0, 0.707, -0.707] });
    expect(data.fundusMarks[1]).toEqual({ side: 'left', x: 50, y: 50, note: '' });
    expect(data.fundusMarks[2]).toEqual({ side: 'left', x: 50, y: 50, note: '', p3: [1, 2, 3] });
    expect(data.fundusMarks[3]).toEqual({ side: 'left', x: 50, y: 50, note: '' });
  });
  it('refuses a mark without a side or off the picture', () => {
    expect(validateData(def.fields, { fundusMarks: [{ x: 1, y: 1 }] }).errors[0].field).toBe('fundusMarks');
    expect(validateData(def.fields, { fundusMarks: [{ side: 'left', x: 101, y: 1 }] }).errors[0].field).toBe('fundusMarks');
  });
});

describe('MSK', () => {
  it('DAS28-ESR / DAS28-CRP worked examples', () => {
    // TJC 8, SJC 5, ESR 30, GH 50: 0.56·√8 + 0.28·√5 + 0.70·ln 30 + 0.014·50
    expect(das28Esr(8, 5, 30, 50)).toBe(5.29);
    // same, CRP 20 mg/L: … + 0.36·ln 21 + 0.7 + 0.96
    expect(das28Crp(8, 5, 20, 50)).toBe(4.97);
    expect(das28Esr(0, 0, 10, 0)).toBe(1.61);
    expect([2.59, 2.6, 3.2, 3.21, 5.1, 5.11].map(das28Category)).toEqual(['REMISSION', 'LOW', 'LOW', 'MODERATE', 'MODERATE', 'HIGH']);
    expect([2.8, 2.9, 10, 22, 22.1].map(cdaiCategory)).toEqual(['REMISSION', 'LOW', 'LOW', 'MODERATE', 'HIGH']);
  });

  it('joint assessment: counts from the chart, all scores, flags', () => {
    const tender = ['SHOULDER_R', 'WRIST_R', 'MCP2_R', 'MCP3_R', 'PIP2_R', 'MCP2_L', 'PIP3_L', 'KNEE_L'];
    const swollen = ['WRIST_R', 'MCP2_R', 'MCP3_R', 'MCP2_L', 'KNEE_L'];
    const { errors, computed, flags } = run('JOINT_ASSESSMENT', {
      joints: { tender, swollen }, esr: 30, crp: 20, patientGlobal: 5, evaluatorGlobal: 4,
    });
    expect(errors).toEqual([]);
    expect(computed).toMatchObject({ tjc: 8, sjc: 5, das28Esr: 5.29, das28EsrLevel: 'HIGH', das28Crp: 4.97, das28CrpLevel: 'MODERATE', cdai: 22, cdaiLevel: 'MODERATE', sdai: 24, sdaiLevel: 'MODERATE' });
    expect(flags).toContain('high');
    expect(flags).not.toContain('moderate');
  });

  it('joint chart: canonical order, unknown joints refused, printed by name', () => {
    const def = getRecordType('JOINT_ASSESSMENT')!;
    const ok = validateData(def.fields, { joints: { tender: ['KNEE_L', 'SHOULDER_R', 'KNEE_L'], swollen: [] } });
    expect(ok.data.joints).toEqual({ tender: ['SHOULDER_R', 'KNEE_L'], swollen: [] });
    expect(validateData(def.fields, { joints: { tender: ['HIP_R'] } }).errors[0].field).toBe('joints');
    expect(validateData(def.fields, { joints: ['KNEE_L'] }).errors[0].field).toBe('joints');
    expect(formatValue(def, 'joints', { joints: { tender: ['SHOULDER_R', 'PIP1_L', 'MCP2_R'], swollen: [] } }))
      .toBe('Douloureuses (3) : épaule D, IP pouce G, MCP2 D · Gonflées (0)');
    expect(jointName('PIP3_L', 'en')).toBe('PIP3 L');
  });

  it('DXA: lowest T-score and WHO category', () => {
    expect(run('DXA', { tSpine: -2.7, tFemoralNeck: -1.8 }).computed).toMatchObject({ tLowest: -2.7, category: 'OSTEOPOROSIS' });
    expect(run('DXA', { tSpine: -2.7, fragilityFracture: true }).computed.category).toBe('SEVERE');
    expect(run('DXA', { tTotalHip: -1.5 }).computed.category).toBe('OSTEOPENIA');
    expect(run('DXA', { tTotalHip: -1 }).computed.category).toBe('NORMAL');
    expect(run('DXA', { tSpine: -3, treatment: 'Alendronate 70 mg/sem' }).flags).not.toContain('osteoporosis');
  });

  it('fracture follow-up flags', () => {
    expect(run('FRACTURE_FOLLOWUP', { neurovascular: 'ABNORMAL', xray: 'DISPLACED' }).flags).toEqual(expect.arrayContaining(['neuro', 'displaced']));
    expect(run('FRACTURE_FOLLOWUP', { wound: 'DISCHARGE' }).flags).toContain('infection');
  });
});

describe('LUNG', () => {
  it('spirometry: ratio, bronchodilator response, pattern, GOLD grade', () => {
    const { computed, flags } = run('SPIROMETRY', { fev1: 2.0, fvc: 3.2, fev1Pct: 60, fvcPct: 90, fev1Post: 2.3, fvcPost: 3.4, fev1PostPct: 69 });
    expect(computed).toMatchObject({ ratio: 63, ratioPost: 68, reversibilityMl: 300, reversibilityPct: 15, pattern: 'OBSTRUCTIVE', gold: 'GOLD2' });
    expect(flags).toEqual(expect.arrayContaining(['reversible', 'obstruction']));
    expect(run('SPIROMETRY', { fev1: 2.4, fvc: 2.8, fvcPct: 70 }).computed.pattern).toBe('RESTRICTIVE');
  });

  it('ACT control levels', () => {
    const act = (v: string) => run('ASTHMA_CONTROL', Object.fromEntries([1, 2, 3, 4, 5].map((i) => [`act${i}`, v]))).computed;
    expect(act('3')).toMatchObject({ act: 15, control: 'UNCONTROLLED' });
    expect(act('4')).toMatchObject({ act: 20, control: 'CONTROLLED' });
    expect(run('ASTHMA_CONTROL', { act1: '5' }).computed.act).toBeUndefined(); // incomplete questionnaire: no score
  });

  it('CAT score and GOLD group', () => {
    const items = Object.fromEntries([1, 2, 3, 4, 5, 6, 7, 8].map((i) => [`cat${i}`, i <= 4 ? '3' : '0']));
    expect(run('COPD_ASSESSMENT', { ...items, mmrc: '1', exacerbations: 0 }).computed).toMatchObject({ cat: 12, catImpact: 'MEDIUM', group: 'B' });
    expect(run('COPD_ASSESSMENT', { ...items, mmrc: '1', exacerbations: 2 }).computed.group).toBe('E');
    expect(copdGroup({ mmrc: '1', cat: 8 })).toBe('A');
  });

  it('sleep apnoea severity and CPAP adherence', () => {
    const r = run('SLEEP_STUDY', { kind: 'PSG', ahi: 32, epworth: 14, cpap: 'CPAP', cpapHours: 3 });
    expect(r.computed.severity).toBe('SEVERE');
    expect(r.flags).toEqual(expect.arrayContaining(['severe', 'sleepy', 'adherence']));
  });
});

describe('MENTAL', () => {
  const answers = (vals: number[]) => Object.fromEntries(vals.map((v, i) => [`item${i + 1}`, String(v)]));
  it('PHQ-9 total, severity, item 9 alert', () => {
    expect(run('PHQ9', answers([1, 1, 1, 1, 1, 1, 1, 1, 0])).computed).toMatchObject({ phq9: 8, severity: 'MILD' });
    expect(run('PHQ9', answers([3, 3, 3, 3, 3, 3, 3, 3, 1])).flags).toEqual(expect.arrayContaining(['suicide', 'severe']));
    expect(run('PHQ9', answers([0, 0, 0, 0, 0, 0, 0, 0, 0])).flags).toEqual([]);
  });
  it('GAD-7', () => {
    const r = run('GAD7', answers([2, 2, 2, 2, 2, 2, 2]));
    expect(r.computed).toMatchObject({ gad7: 14, severity: 'MODERATE' });
    expect(r.flags).toContain('likely');
  });
  it('suicide risk summary', () => {
    expect(run('RISK_ASSESSMENT', { ideation: 'ACTIVE', previousAttempt: true }).computed.risk).toBe('HIGH');
    expect(run('RISK_ASSESSMENT', { ideation: 'PASSIVE' }).computed.risk).toBe('LOW');
    expect(run('RISK_ASSESSMENT', { ideation: 'PASSIVE', selfHarm: true }).computed.risk).toBe('MODERATE');
  });
});

describe('NEURO', () => {
  it('Glasgow', () => {
    expect(run('GCS', { eyes: '4', verbal: '5', motor: '6' }).computed).toMatchObject({ gcs: 15, severity: 'MILD' });
    const r = run('GCS', { eyes: '2', verbal: '2', motor: '4', pupils: { right: 'FIXED' } });
    expect(r.computed).toMatchObject({ gcs: 8, severity: 'SEVERE' });
    expect(r.flags).toEqual(expect.arrayContaining(['airway', 'pupil']));
  });
  it('NIHSS', () => {
    const zero = Object.fromEntries(['n1a', 'n1b', 'n1c', 'n2', 'n3', 'n4', 'n5a', 'n5b', 'n6a', 'n6b', 'n7', 'n8', 'n9', 'n10', 'n11'].map((k) => [k, '0']));
    expect(run('NIHSS', zero).computed).toMatchObject({ nihss: 0, severity: 'NONE' });
    expect(run('NIHSS', { ...zero, n4: '2', n5a: '4', n6a: '4', n9: '3' }).computed).toMatchObject({ nihss: 13, severity: 'MODERATE' });
  });
  it('MoCA schooling point, MMSE levels', () => {
    expect(run('COGNITIVE_TEST', { test: 'MOCA', score: 25, schoolingYears: 10 }).computed).toMatchObject({ adjusted: 26, level: 'NORMAL' });
    expect(run('COGNITIVE_TEST', { test: 'MOCA', score: 25, schoolingYears: 14 }).computed.level).toBe('MILD');
    expect(run('COGNITIVE_TEST', { test: 'MMSE', score: 22 }).computed.level).toBe('MILD');
  });
  it('EDSS, epilepsy and headache flags', () => {
    expect(run('MS_REVIEW', { edss: '6' }).computed.edssValue).toBe(6);
    expect(run('MS_REVIEW', { edss: '6' }).flags).toContain('aid');
    expect(run('EPILEPSY_REVIEW', { seizures: 1, lastSeizure: '2026-03-01' }).flags).toContain('driving');
    expect(run('EPILEPSY_REVIEW', { seizures: 0, childbearing: true, treatment: 'Dépakine 500 mg x2' }).flags).toContain('valproate');
    expect(run('HEADACHE_REVIEW', { headacheDays: 12, acuteDays: 10, acuteKind: 'TRIPTAN' }).flags).toContain('overuse');
    expect(run('HEADACHE_REVIEW', { headacheDays: 12, acuteDays: 10, acuteKind: 'SIMPLE' }).flags).not.toContain('overuse');
  });
});

describe('GI', () => {
  it('FIB-4 with the age cut-off', () => {
    // 50 y, AST 40, ALT 36, platelets 200: 50 × 40 / (200 × 6) = 1.67
    expect(fib4(50, 40, 36, 200)).toBe(1.67);
    const c50 = ctx({ patient: { sex: 'M', dateOfBirth: '1976-01-01' } });
    expect(run('LIVER_FOLLOWUP', { ast: 40, alt: 36, platelets: 200 }, c50).computed).toMatchObject({ fib4: 1.67, fib4Level: 'GREY' });
    // 76 y: lower cut-off 2.0
    expect(run('LIVER_FOLLOWUP', { ast: 20, alt: 36, platelets: 300 }).computed.fib4Level).toBe('LOW');
    expect(run('LIVER_FOLLOWUP', { stiffness: 14 }).flags).toContain('cirrhosis');
  });
  it('Boston preparation score', () => {
    const r = run('ENDOSCOPY', { kind: 'COLONOSCOPY', bbpsRight: '3', bbpsTransverse: '2', bbpsLeft: '1' });
    expect(r.computed.bbps).toBe(6);
    expect(r.flags).toContain('prep'); // one segment < 2
  });
  it('Harvey-Bradshaw and partial Mayo', () => {
    expect(run('IBD_REVIEW', { disease: 'CROHN', hbiWellbeing: '1', hbiPain: '2', hbiStools: 4, hbiMass: '0', hbiComplications: ['APHTHAE'] }).computed)
      .toMatchObject({ hbi: 8, activity: 'MODERATE' });
    expect(run('IBD_REVIEW', { disease: 'UC', mayoStool: '2', mayoBleeding: '1', mayoGlobal: '2' }).computed).toMatchObject({ mayo: 5, activity: 'MODERATE' });
  });
});

describe('KIDNEY and URO', () => {
  it('CKD stage and KDIGO risk', () => {
    expect(kdigoRisk('G3a', 'A1')).toBe('MODERATE');
    expect(kdigoRisk('G2', 'A3')).toBe('HIGH');
    // woman, 60 y, creatinine 20 mg/L → eGFR 28 (G4)
    const r = run('CKD_REVIEW', { creatinine: 20, uacr: 100 }, ctx({ patient: { sex: 'F', dateOfBirth: '1966-01-01' } }));
    expect(r.computed).toMatchObject({ egfr: 28, stage: 'G4 A2', risk: 'VERY_HIGH' });
    expect(r.flags).toEqual(expect.arrayContaining(['refer', 'raas']));
  });
  it('dialysis weight gain', () => {
    const r = run('DIALYSIS_SESSION', { dryWeight: 70, weightBefore: 73, weightAfter: 70.5, ktv: 1.1 });
    expect(r.computed).toMatchObject({ idwg: 3, idwgPct: 4.3, ultrafiltration: 2.5 });
    expect(r.flags).toEqual(expect.arrayContaining(['idwg', 'ktv']));
  });
  it('IPSS and PSA', () => {
    const items = Object.fromEntries([1, 2, 3, 4, 5, 6, 7].map((i) => [`ipss${i}`, '3']));
    expect(run('IPSS', { ...items, qol: '4' }).computed).toMatchObject({ ipss: 21, severity: 'SEVERE' });
    const p = run('PROSTATE_FOLLOWUP', { psa: 6, freePsa: 1.2, volume: 30 });
    expect(p.computed).toMatchObject({ freeRatio: 20, density: 0.2 });
    expect(p.flags).toEqual(expect.arrayContaining(['psaHigh', 'density', 'freeRatio']));
  });
});

describe('ONCO, SURGERY, SESSIONS, NUTRITION', () => {
  it('chemotherapy cycle: BSA, blood counts, next cycle', () => {
    expect(bsaMosteller(170, 70)).toBe(1.82);
    const r = run('CHEMO_CYCLE', { protocol: 'FOLFOX', cycle: 3, plannedCycles: 12, intervalDays: 14, decision: 'GIVEN', weight: 70, height: 170, neutrophils: 1.2, toxNausea: '1', toxNeuropathy: '3' });
    expect(r.computed).toMatchObject({ bsa: 1.82, maxGrade: 3, nextCycle: '2026-06-15' });
    expect(r.flags).toEqual(expect.arrayContaining(['neutropenia', 'grade3']));
    expect(run('CHEMO_CYCLE', { protocol: 'X', cycle: 12, plannedCycles: 12, intervalDays: 14, decision: 'GIVEN', weight: 70, height: 170 }).computed.nextCycle).toBeUndefined();
  });
  it('radiotherapy dose per fraction', () => {
    expect(run('RADIOTHERAPY', { target: 'Sein G', totalDose: 50, fractions: 25, fractionsDone: 10 }).computed).toMatchObject({ dosePerFraction: 2, doseGiven: 20 });
  });
  it('pre-op Lee score and post-op day', () => {
    const pre = run('PREOP_ASSESSMENT', { procedure: 'Colectomie', asa: '3', rcri: ['HIGH_RISK_SURGERY', 'INSULIN'], functionalCapacity: 'POOR', fit: 'FIT' });
    expect(pre.computed.rcriScore).toBe(2);
    expect(pre.flags).toEqual(expect.arrayContaining(['cardiac', 'asa']));
    const post = run('POSTOP_FOLLOWUP', { surgeryDate: '2026-05-29', temperature: 39, complications: ['LEAK'], clavien: 'IIIB' });
    expect(post.computed.postopDay).toBe(3);
    expect(post.flags).toEqual(expect.arrayContaining(['fever', 'leak', 'severe']));
  });
  it('nutrition: BMI, undernutrition, diet plan grams', () => {
    expect(run('NUTRITION_VISIT', { weight: 80, height: 160 }).computed).toMatchObject({ bmiCategory: 'OBESE1' });
    expect(run('NUTRITION_VISIT', { weight: 54, height: 170, usualWeight: 58, lossPeriod: '1M' }, ctx({ patient: { sex: 'F', dateOfBirth: '1990-01-01' } })).flags).toContain('undernutrition');
    expect(run('DIET_PLAN', { kcal: 2000, proteinPct: 20, carbsPct: 50, fatPct: 30 }).computed).toMatchObject({ proteinG: 100, carbsG: 250, fatG: 67 });
    expect(run('DIET_PLAN', { kcal: 2000, proteinPct: 20, carbsPct: 50, fatPct: 25 }).flags).toContain('split');
  });
});
