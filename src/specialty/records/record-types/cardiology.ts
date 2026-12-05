/**
 * Cardiology (module CARDIO): blood pressure follow-up, ECG, echocardiography,
 * atrial-fibrillation risk scores, anticoagulation (INR) and implanted devices.
 *
 * Formulas (check against the references before relying on them):
 * - QTc Bazett: QT / √RR, RR = 60 / HR (s). QTc Fridericia: QT / ∛RR.
 * - Office BP grades (ESC/ESH 2018): grade 1 ≥ 140/90, grade 2 ≥ 160/100, grade 3 ≥ 180/110.
 * - CHA₂DS₂-VASc (Lip 2010): CHF 1, hypertension 1, age ≥ 75 2, diabetes 1,
 *   stroke/TIA/thromboembolism 2, vascular disease 1, age 65–74 1, female 1.
 * - HAS-BLED (Pisters 2010): one point each for uncontrolled hypertension,
 *   abnormal renal function, abnormal liver function, stroke, bleeding,
 *   labile INR, age > 65, drugs (antiplatelets/NSAIDs), alcohol.
 * - Echo: LVEF < 40 % reduced, 40–49 % mildly reduced (ESC 2021 heart failure).
 */
import { ageOn } from './engine';
import { L, opt, conclusionFields, isNum } from './helpers';
import type { ComputeContext, RecordTypeDef } from './types';

export function qtcBazett(qtMs?: number, hr?: number): number | null {
  if (!isNum(qtMs) || !isNum(hr) || hr <= 0) return null;
  return Math.round(qtMs / Math.sqrt(60 / hr));
}

export function qtcFridericia(qtMs?: number, hr?: number): number | null {
  if (!isNum(qtMs) || !isNum(hr) || hr <= 0) return null;
  return Math.round(qtMs / Math.cbrt(60 / hr));
}

/** Office BP grade: 0 normal / high-normal, 1–3 hypertension grades. */
export function bpGrade(sys?: number, dia?: number): number | null {
  if (!isNum(sys) && !isNum(dia)) return null;
  const s = sys ?? 0, d = dia ?? 0;
  if (s >= 180 || d >= 110) return 3;
  if (s >= 160 || d >= 100) return 2;
  if (s >= 140 || d >= 90) return 1;
  return 0;
}

export function cha2ds2vasc(criteria: string[] | undefined, age: number | null, sex: 'M' | 'F' | null): number {
  const c = new Set(criteria ?? []);
  let s = 0;
  if (c.has('CHF')) s += 1;
  if (c.has('HTN')) s += 1;
  if (c.has('DIABETES')) s += 1;
  if (c.has('STROKE')) s += 2;
  if (c.has('VASCULAR')) s += 1;
  if (age != null) s += age >= 75 ? 2 : age >= 65 ? 1 : 0;
  if (sex === 'F') s += 1;
  return s;
}

export function hasBled(criteria: string[] | undefined, age: number | null): number {
  const c = new Set(criteria ?? []);
  const keys = ['HTN_UNCONTROLLED', 'RENAL', 'LIVER', 'STROKE', 'BLEEDING', 'LABILE_INR', 'DRUGS', 'ALCOHOL'];
  return keys.filter((k) => c.has(k)).length + (age != null && age > 65 ? 1 : 0);
}

const ageAt = (ctx: ComputeContext) => ageOn(ctx.patient.dateOfBirth, ctx.recordedOn);

const S = {
  bp: L('Pression artérielle', 'Blood pressure', 'ضغط الدم'),
  body: L('Mesures', 'Measurements', 'القياسات'),
  rhythm: L('Rythme', 'Rhythm', 'النظم'),
  intervals: L('Intervalles', 'Intervals', 'الفواصل'),
  findings: L('Anomalies', 'Findings', 'الملاحظات'),
  lv: L('Ventricule gauche', 'Left ventricle', 'البطين الأيسر'),
  right: L('Cœur droit', 'Right heart', 'القلب الأيمن'),
  valves: L('Valves et péricarde', 'Valves and pericardium', 'الصمامات والتامور'),
  stroke: L('Risque d\'AVC (CHA₂DS₂-VASc)', 'Stroke risk (CHA₂DS₂-VASc)', 'خطر الجلطة الدماغية (CHA₂DS₂-VASc)'),
  bleeding: L('Risque hémorragique (HAS-BLED)', 'Bleeding risk (HAS-BLED)', 'خطر النزيف (HAS-BLED)'),
  treatment: L('Traitement', 'Treatment', 'العلاج'),
  device: L('Appareil', 'Device', 'الجهاز'),
  notes: L('Conclusion', 'Conclusion', 'الخلاصة'),
};

// ─── Blood pressure follow-up ─────────────────────────────────────────────

const BP_FOLLOWUP: RecordTypeDef = {
  key: 'BP_FOLLOWUP',
  module: 'CARDIO',
  label: L('Suivi tensionnel', 'Blood pressure follow-up', 'متابعة ضغط الدم'),
  sections: { bp: S.bp, body: S.body, notes: S.notes },
  fields: [
    { key: 'bpSys', section: 'bp', type: 'number', unit: 'mmHg', min: 60, max: 280, decimals: 0, required: true, label: L('TA systolique', 'Systolic BP', 'الضغط الانقباضي') },
    { key: 'bpDia', section: 'bp', type: 'number', unit: 'mmHg', min: 30, max: 160, decimals: 0, required: true, label: L('TA diastolique', 'Diastolic BP', 'الضغط الانبساطي') },
    { key: 'hr', section: 'bp', type: 'number', unit: 'bpm', min: 20, max: 250, decimals: 0, label: L('Fréquence cardiaque', 'Heart rate', 'نبض القلب') },
    { key: 'setting', carry: true, section: 'bp', type: 'select', label: L('Mesure', 'Measured', 'مكان القياس'), options: [
      opt('OFFICE', 'Au cabinet', 'In the office', 'في العيادة'),
      opt('HOME', 'Automesure', 'Home readings', 'قياس منزلي'),
      opt('ABPM', 'MAPA (24 h)', 'Ambulatory (24 h)', 'قياس متنقل 24 ساعة'),
    ] },
    { key: 'weightKg', section: 'body', type: 'number', unit: 'kg', min: 2, max: 300, decimals: 1, label: L('Poids', 'Weight', 'الوزن') },
    { key: 'waistCm', section: 'body', type: 'number', unit: 'cm', min: 30, max: 250, decimals: 0, label: L('Tour de taille', 'Waist', 'محيط الخصر') },
    { key: 'symptoms', section: 'notes', type: 'multi', label: L('Symptômes', 'Symptoms', 'الأعراض'), options: [
      opt('CHEST_PAIN', 'Douleur thoracique', 'Chest pain', 'ألم في الصدر'),
      opt('DYSPNEA', 'Essoufflement', 'Shortness of breath', 'ضيق التنفس'),
      opt('PALPITATIONS', 'Palpitations', 'Palpitations', 'خفقان'),
      opt('SYNCOPE', 'Malaise / syncope', 'Fainting', 'إغماء'),
      opt('EDEMA', 'Œdèmes des jambes', 'Leg swelling', 'تورم الساقين'),
      opt('HEADACHE', 'Céphalées', 'Headache', 'صداع'),
    ] },
    ...conclusionFields(),
  ],
  computed: [
    { key: 'grade', section: 'bp', format: 'text', label: L('Classification', 'Category', 'التصنيف'),
      options: [
        opt('G0', 'Non hypertendu', 'Not hypertensive', 'ضغط غير مرتفع'),
        opt('G1', 'HTA grade 1', 'Grade 1 hypertension', 'ارتفاع ضغط درجة 1'),
        opt('G2', 'HTA grade 2', 'Grade 2 hypertension', 'ارتفاع ضغط درجة 2'),
        opt('G3', 'HTA grade 3', 'Grade 3 hypertension', 'ارتفاع ضغط درجة 3'),
      ],
      compute: (d) => {
        const g = bpGrade(d.bpSys, d.bpDia);
        return g == null ? null : `G${g}`;
      } },
  ],
  flags: [
    { key: 'crisis', level: 'danger', label: L('HTA grade 3 (≥ 180/110)', 'Grade 3 hypertension (≥ 180/110)', 'ارتفاع ضغط درجة 3 (≥ 180/110)'), when: (d) => bpGrade(d.bpSys, d.bpDia) === 3 },
    { key: 'grade2', level: 'warning', label: L('HTA grade 2 (≥ 160/100)', 'Grade 2 hypertension (≥ 160/100)', 'ارتفاع ضغط درجة 2 (≥ 160/100)'), when: (d) => bpGrade(d.bpSys, d.bpDia) === 2 },
    { key: 'grade1', level: 'info', label: L('HTA grade 1 (≥ 140/90)', 'Grade 1 hypertension (≥ 140/90)', 'ارتفاع ضغط درجة 1 (≥ 140/90)'), when: (d) => bpGrade(d.bpSys, d.bpDia) === 1 },
    { key: 'brady', level: 'warning', label: L('Bradycardie (< 50/min)', 'Slow heart rate (< 50/min)', 'بطء القلب (< 50/د)'), when: (d) => isNum(d.hr) && d.hr < 50 },
    { key: 'tachy', level: 'warning', label: L('Tachycardie (> 100/min)', 'Fast heart rate (> 100/min)', 'تسرع القلب (> 100/د)'), when: (d) => isNum(d.hr) && d.hr > 100 },
    { key: 'chest_pain', level: 'danger', label: L('Douleur thoracique signalée', 'Chest pain reported', 'ألم في الصدر'), when: (d) => (d.symptoms ?? []).includes('CHEST_PAIN') },
  ],
  charts: [
    { field: 'bpSys', normal: { max: 140 } },
    { field: 'bpDia', normal: { max: 90 } },
    { field: 'hr', normal: { min: 50, max: 100 } },
    { field: 'weightKg' },
  ],
  summary: ['bpSys', 'bpDia', 'hr', 'setting', 'weightKg'],
};

// ─── ECG ──────────────────────────────────────────────────────────────────

const ECG: RecordTypeDef = {
  key: 'ECG',
  attachments: true,
  module: 'CARDIO',
  label: L('ECG', 'ECG', 'تخطيط القلب'),
  sections: { rhythm: S.rhythm, intervals: S.intervals, findings: S.findings, notes: S.notes },
  fields: [
    { key: 'rhythm', section: 'rhythm', type: 'select', required: true, label: L('Rythme', 'Rhythm', 'النظم'), options: [
      opt('SINUS', 'Sinusal', 'Sinus', 'جيبي'),
      opt('AF', 'Fibrillation atriale', 'Atrial fibrillation', 'رجفان أذيني'),
      opt('FLUTTER', 'Flutter atrial', 'Atrial flutter', 'رفرفة أذينية'),
      opt('JUNCTIONAL', 'Jonctionnel', 'Junctional', 'وصلي'),
      opt('PACED', 'Électro-entraîné', 'Paced', 'منظم بجهاز'),
      opt('SVT', 'Tachycardie supraventriculaire', 'Supraventricular tachycardia', 'تسرع فوق بطيني'),
      opt('VT', 'Tachycardie ventriculaire', 'Ventricular tachycardia', 'تسرع بطيني'),
      opt('OTHER', 'Autre', 'Other', 'آخر'),
    ] },
    { key: 'hr', section: 'rhythm', type: 'number', unit: 'bpm', min: 20, max: 300, decimals: 0, required: true, label: L('Fréquence', 'Rate', 'المعدل') },
    { key: 'axis', section: 'rhythm', type: 'number', unit: '°', min: -180, max: 180, decimals: 0, label: L('Axe du QRS', 'QRS axis', 'محور QRS') },
    { key: 'pr', section: 'intervals', type: 'number', unit: 'ms', min: 40, max: 500, decimals: 0, label: L('PR', 'PR', 'PR') },
    { key: 'qrs', section: 'intervals', type: 'number', unit: 'ms', min: 40, max: 250, decimals: 0, label: L('QRS', 'QRS', 'QRS') },
    { key: 'qt', section: 'intervals', type: 'number', unit: 'ms', min: 200, max: 700, decimals: 0, label: L('QT', 'QT', 'QT') },
    { key: 'findings', section: 'findings', type: 'multi', label: L('Anomalies', 'Findings', 'الملاحظات'), options: [
      opt('LVH', 'Hypertrophie ventriculaire gauche', 'Left ventricular hypertrophy', 'تضخم البطين الأيسر'),
      opt('LBBB', 'Bloc de branche gauche', 'Left bundle branch block', 'إحصار الحزمة اليسرى'),
      opt('RBBB', 'Bloc de branche droit', 'Right bundle branch block', 'إحصار الحزمة اليمنى'),
      opt('AVB1', 'BAV 1er degré', '1st degree AV block', 'إحصار أذيني بطيني درجة 1'),
      opt('AVB2', 'BAV 2e degré', '2nd degree AV block', 'إحصار أذيني بطيني درجة 2'),
      opt('AVB3', 'BAV complet', 'Complete AV block', 'إحصار أذيني بطيني كامل'),
      opt('ST_ELEVATION', 'Sus-décalage du ST', 'ST elevation', 'ارتفاع مقطع ST'),
      opt('ST_DEPRESSION', 'Sous-décalage du ST', 'ST depression', 'انخفاض مقطع ST'),
      opt('T_INVERSION', 'Ondes T négatives', 'T-wave inversion', 'انقلاب الموجة T'),
      opt('Q_WAVES', 'Ondes Q de nécrose', 'Pathological Q waves', 'موجات Q مرضية'),
      opt('PVC', 'Extrasystoles ventriculaires', 'Ventricular ectopics', 'انقباضات بطينية خارجة'),
      opt('PAC', 'Extrasystoles atriales', 'Atrial ectopics', 'انقباضات أذينية خارجة'),
    ] },
    ...conclusionFields(),
  ],
  computed: [
    { key: 'qtcBazett', section: 'intervals', unit: 'ms', label: L('QTc (Bazett)', 'QTc (Bazett)', 'QTc (بازيت)'), compute: (d) => qtcBazett(d.qt, d.hr) },
    { key: 'qtcFridericia', section: 'intervals', unit: 'ms', label: L('QTc (Fridericia)', 'QTc (Fridericia)', 'QTc (فريدريشيا)'), compute: (d) => qtcFridericia(d.qt, d.hr) },
  ],
  flags: [
    { key: 'stemi', level: 'danger', label: L('Sus-décalage du ST', 'ST elevation', 'ارتفاع مقطع ST'), when: (d) => (d.findings ?? []).includes('ST_ELEVATION') },
    { key: 'vt', level: 'danger', label: L('Tachycardie ventriculaire', 'Ventricular tachycardia', 'تسرع بطيني'), when: (d) => d.rhythm === 'VT' },
    { key: 'avb3', level: 'danger', label: L('BAV complet', 'Complete AV block', 'إحصار كامل'), when: (d) => (d.findings ?? []).includes('AVB3') },
    { key: 'qtc_500', level: 'danger', label: L('QTc ≥ 500 ms', 'QTc ≥ 500 ms', 'QTc ≥ 500 مث'), when: (d) => (d.qtcFridericia ?? d.qtcBazett ?? 0) >= 500 },
    { key: 'qtc_long', level: 'warning', label: L('QT long', 'Long QT', 'QT طويل'),
      when: (d, ctx) => {
        const q = d.qtcFridericia ?? d.qtcBazett;
        return isNum(q) && q < 500 && q > (ctx.patient.sex === 'F' ? 470 : 450);
      } },
    { key: 'af', level: 'warning', label: L('FA / flutter : évaluer l\'anticoagulation', 'AF / flutter: assess anticoagulation', 'رجفان/رفرفة: تقييم مضادات التخثر'), when: (d) => d.rhythm === 'AF' || d.rhythm === 'FLUTTER' },
    { key: 'wide_qrs', level: 'info', label: L('QRS large (≥ 120 ms)', 'Wide QRS (≥ 120 ms)', 'QRS عريض (≥ 120 مث)'), when: (d) => isNum(d.qrs) && d.qrs >= 120 },
    { key: 'long_pr', level: 'info', label: L('PR long (> 200 ms)', 'Long PR (> 200 ms)', 'PR طويل (> 200 مث)'), when: (d) => isNum(d.pr) && d.pr > 200 },
  ],
  charts: [{ field: 'hr' }, { field: 'qtcFridericia', normal: { max: 450 } }],
  summary: ['rhythm', 'hr', 'pr', 'qrs', 'qtcFridericia'],
  normal: {
    rhythm: 'SINUS',
    findings: [],
    conclusion: L('Rythme sinusal régulier, pas de trouble de la conduction ni de la repolarisation.', 'Regular sinus rhythm, no conduction or repolarisation abnormality.', 'نظم جيبي منتظم، لا اضطراب في التوصيل أو عودة الاستقطاب.'),
  },
};

// ─── Echocardiography ─────────────────────────────────────────────────────

const ECHO: RecordTypeDef = {
  key: 'ECHO',
  attachments: true,
  module: 'CARDIO',
  label: L('Échocardiographie', 'Echocardiography', 'تخطيط صدى القلب'),
  sections: { lv: S.lv, right: S.right, valves: S.valves, notes: S.notes },
  fields: [
    { key: 'lvef', section: 'lv', type: 'number', unit: '%', min: 5, max: 90, decimals: 0, required: true, label: L('FEVG', 'LVEF', 'الكسر القذفي') },
    { key: 'lvedd', section: 'lv', type: 'number', unit: 'mm', min: 20, max: 100, decimals: 0, label: L('DTDVG', 'LV end-diastolic diameter', 'قطر البطين الأيسر الانبساطي') },
    { key: 'ivs', section: 'lv', type: 'number', unit: 'mm', min: 3, max: 40, decimals: 0, label: L('Septum (SIV)', 'Septum (IVS)', 'الحاجز') },
    { key: 'pw', section: 'lv', type: 'number', unit: 'mm', min: 3, max: 40, decimals: 0, label: L('Paroi postérieure', 'Posterior wall', 'الجدار الخلفي') },
    { key: 'la', section: 'lv', type: 'number', unit: 'mm', min: 15, max: 90, decimals: 0, label: L('Oreillette gauche', 'Left atrium', 'الأذين الأيسر') },
    { key: 'kinetics', section: 'lv', type: 'select', label: L('Cinétique', 'Wall motion', 'حركة الجدار'), options: [
      opt('NORMAL', 'Normale', 'Normal', 'طبيعية'),
      opt('SEGMENTAL', 'Troubles segmentaires', 'Regional abnormality', 'اضطراب قطعي'),
      opt('GLOBAL', 'Hypokinésie globale', 'Global hypokinesia', 'نقص حركة شامل'),
    ] },
    { key: 'tapse', section: 'right', type: 'number', unit: 'mm', min: 3, max: 40, decimals: 0, label: L('TAPSE', 'TAPSE', 'TAPSE') },
    { key: 'pasp', section: 'right', type: 'number', unit: 'mmHg', min: 10, max: 120, decimals: 0, label: L('PAPS', 'Pulmonary artery systolic pressure', 'ضغط الشريان الرئوي الانقباضي') },
    { key: 'valves', section: 'valves', type: 'multi', label: L('Valvulopathies', 'Valve disease', 'أمراض الصمامات'), options: [
      opt('MR', 'Insuffisance mitrale', 'Mitral regurgitation', 'قصور الصمام التاجي'),
      opt('MS', 'Rétrécissement mitral', 'Mitral stenosis', 'تضيق الصمام التاجي'),
      opt('AR', 'Insuffisance aortique', 'Aortic regurgitation', 'قصور الصمام الأبهري'),
      opt('AS', 'Rétrécissement aortique', 'Aortic stenosis', 'تضيق الصمام الأبهري'),
      opt('TR', 'Insuffisance tricuspide', 'Tricuspid regurgitation', 'قصور الصمام ثلاثي الشرف'),
      opt('PROSTHESIS', 'Prothèse valvulaire', 'Prosthetic valve', 'صمام اصطناعي'),
    ] },
    { key: 'valveSeverity', section: 'valves', type: 'select', label: L('Sévérité', 'Severity', 'الشدة'), showIf: { field: 'valves', in: ['MR', 'MS', 'AR', 'AS', 'TR', 'PROSTHESIS'] }, options: [
      opt('MILD', 'Minime', 'Mild', 'خفيفة'), opt('MODERATE', 'Modérée', 'Moderate', 'متوسطة'), opt('SEVERE', 'Sévère', 'Severe', 'شديدة'),
    ] },
    { key: 'pericardium', section: 'valves', type: 'select', label: L('Péricarde', 'Pericardium', 'التامور'), options: [
      opt('DRY', 'Sec', 'No effusion', 'لا انصباب'),
      opt('SMALL', 'Épanchement minime', 'Small effusion', 'انصباب خفيف'),
      opt('LARGE', 'Épanchement abondant', 'Large effusion', 'انصباب كبير'),
    ] },
    ...conclusionFields(),
  ],
  computed: [
    { key: 'efClass', section: 'lv', format: 'text', label: L('Fonction systolique', 'Systolic function', 'الوظيفة الانقباضية'),
      options: [
        opt('REDUCED', 'Altérée (< 40 %)', 'Reduced (< 40%)', 'منخفضة (< 40%)'),
        opt('MILDLY_REDUCED', 'Modérément altérée (40–49 %)', 'Mildly reduced (40–49%)', 'منخفضة قليلا (40–49%)'),
        opt('PRESERVED', 'Préservée (≥ 50 %)', 'Preserved (≥ 50%)', 'محفوظة (≥ 50%)'),
      ],
      compute: (d) => (!isNum(d.lvef) ? null : d.lvef < 40 ? 'REDUCED' : d.lvef < 50 ? 'MILDLY_REDUCED' : 'PRESERVED') },
  ],
  flags: [
    { key: 'ef_low', level: 'danger', label: L('FEVG < 40 %', 'LVEF < 40%', 'الكسر القذفي < 40%'), when: (d) => isNum(d.lvef) && d.lvef < 40 },
    { key: 'ef_mid', level: 'warning', label: L('FEVG 40–49 %', 'LVEF 40–49%', 'الكسر القذفي 40–49%'), when: (d) => isNum(d.lvef) && d.lvef >= 40 && d.lvef < 50 },
    { key: 'lvh', level: 'info', label: L('Hypertrophie VG (paroi ≥ 12 mm)', 'LV hypertrophy (wall ≥ 12 mm)', 'تضخم البطين الأيسر (≥ 12 مم)'), when: (d) => (d.ivs ?? 0) >= 12 || (d.pw ?? 0) >= 12 },
    { key: 'rv', level: 'warning', label: L('Dysfonction VD (TAPSE < 17 mm)', 'RV dysfunction (TAPSE < 17 mm)', 'خلل البطين الأيمن (TAPSE < 17)'), when: (d) => isNum(d.tapse) && d.tapse < 17 },
    { key: 'pah', level: 'warning', label: L('PAPS élevée (> 35 mmHg)', 'High pulmonary pressure (> 35 mmHg)', 'ارتفاع الضغط الرئوي (> 35)'), when: (d) => isNum(d.pasp) && d.pasp > 35 },
    { key: 'severe_valve', level: 'danger', label: L('Valvulopathie sévère', 'Severe valve disease', 'مرض صمامي شديد'), when: (d) => d.valveSeverity === 'SEVERE' },
    { key: 'effusion', level: 'danger', label: L('Épanchement péricardique abondant', 'Large pericardial effusion', 'انصباب تاموري كبير'), when: (d) => d.pericardium === 'LARGE' },
  ],
  charts: [{ field: 'lvef', normal: { min: 50 } }, { field: 'pasp', normal: { max: 35 } }],
  summary: ['lvef', 'lvedd', 'tapse', 'pasp', 'valves'],
};

// ─── Atrial fibrillation risk scores ──────────────────────────────────────

const AF_RISK: RecordTypeDef = {
  key: 'AF_RISK',
  module: 'CARDIO',
  label: L('Scores de la FA (CHA₂DS₂-VASc, HAS-BLED)', 'AF scores (CHA₂DS₂-VASc, HAS-BLED)', 'مؤشرات الرجفان الأذيني'),
  sections: { stroke: S.stroke, bleeding: S.bleeding, notes: S.notes },
  fields: [
    { key: 'strokeCriteria', carry: true, section: 'stroke', type: 'multi', label: L('Critères (l\'âge et le sexe sont pris du dossier)', 'Criteria (age and sex come from the file)', 'المعايير (العمر والجنس من الملف)'), options: [
      opt('CHF', 'Insuffisance cardiaque', 'Heart failure', 'قصور القلب'),
      opt('HTN', 'Hypertension', 'Hypertension', 'ارتفاع الضغط'),
      opt('DIABETES', 'Diabète', 'Diabetes', 'السكري'),
      opt('STROKE', 'AVC / AIT / embolie', 'Stroke / TIA / embolism', 'جلطة دماغية / نوبة عابرة'),
      opt('VASCULAR', 'Maladie vasculaire (IDM, AOMI, plaque aortique)', 'Vascular disease (MI, PAD, aortic plaque)', 'مرض وعائي'),
    ] },
    { key: 'bleedingCriteria', carry: true, section: 'bleeding', type: 'multi', label: L('Critères', 'Criteria', 'المعايير'), options: [
      opt('HTN_UNCONTROLLED', 'HTA non contrôlée (PAS > 160)', 'Uncontrolled hypertension (SBP > 160)', 'ضغط غير مضبوط'),
      opt('RENAL', 'Insuffisance rénale', 'Abnormal renal function', 'قصور كلوي'),
      opt('LIVER', 'Atteinte hépatique', 'Abnormal liver function', 'قصور كبدي'),
      opt('STROKE', 'Antécédent d\'AVC', 'Previous stroke', 'جلطة دماغية سابقة'),
      opt('BLEEDING', 'Saignement / anémie', 'Bleeding history / anemia', 'نزيف سابق / فقر دم'),
      opt('LABILE_INR', 'INR instable', 'Labile INR', 'INR غير مستقر'),
      opt('DRUGS', 'Antiagrégants / AINS', 'Antiplatelets / NSAIDs', 'مضادات الصفائح / مضادات الالتهاب'),
      opt('ALCOHOL', 'Alcool', 'Alcohol', 'الكحول'),
    ] },
    ...conclusionFields(),
  ],
  computed: [
    { key: 'cha2ds2vasc', section: 'stroke', label: L('CHA₂DS₂-VASc', 'CHA₂DS₂-VASc', 'CHA₂DS₂-VASc'),
      compute: (d, ctx) => cha2ds2vasc(d.strokeCriteria, ageAt(ctx), ctx.patient.sex) },
    { key: 'hasBled', section: 'bleeding', label: L('HAS-BLED', 'HAS-BLED', 'HAS-BLED'),
      compute: (d, ctx) => hasBled(d.bleedingCriteria, ageAt(ctx)) },
  ],
  flags: [
    { key: 'anticoag', level: 'warning', label: L('Anticoagulation recommandée', 'Anticoagulation recommended', 'يوصى بمضادات التخثر'),
      when: (d, ctx) => d.cha2ds2vasc >= (ctx.patient.sex === 'F' ? 3 : 2) },
    { key: 'anticoag_consider', level: 'info', label: L('Anticoagulation à discuter', 'Consider anticoagulation', 'مناقشة مضادات التخثر'),
      when: (d, ctx) => d.cha2ds2vasc === (ctx.patient.sex === 'F' ? 2 : 1) },
    { key: 'bleed_high', level: 'warning', label: L('Risque hémorragique élevé (HAS-BLED ≥ 3)', 'High bleeding risk (HAS-BLED ≥ 3)', 'خطر نزيف مرتفع (≥ 3)'), when: (d) => d.hasBled >= 3 },
  ],
  summary: ['cha2ds2vasc', 'hasBled'],
};

// ─── Anticoagulation (INR) ────────────────────────────────────────────────

const INR_CHECK: RecordTypeDef = {
  key: 'INR_CHECK',
  module: 'CARDIO',
  label: L('Suivi des AVK (INR)', 'Anticoagulation (INR)', 'متابعة مضادات التخثر (INR)'),
  sections: { treatment: S.treatment, notes: S.notes },
  fields: [
    { key: 'drug', carry: true, section: 'treatment', type: 'select', required: true, label: L('Médicament', 'Drug', 'الدواء'), options: [
      opt('ACENOCOUMAROL', 'Acénocoumarol (Sintrom)', 'Acenocoumarol', 'أسينوكومارول'),
      opt('WARFARIN', 'Warfarine', 'Warfarin', 'وارفارين'),
      opt('FLUINDIONE', 'Fluindione', 'Fluindione', 'فلوينديون'),
    ] },
    { key: 'inr', section: 'treatment', type: 'number', min: 0.5, max: 15, decimals: 1, required: true, label: L('INR', 'INR', 'INR') },
    { key: 'targetMin', carry: true, section: 'treatment', type: 'number', min: 1, max: 5, decimals: 1, label: L('Cible minimale', 'Target from', 'الهدف من'), hint: L('2 par défaut (2,5 pour une valve mécanique)', 'Default 2 (2.5 for a mechanical valve)', '2 افتراضيا') },
    { key: 'targetMax', carry: true, section: 'treatment', type: 'number', min: 1, max: 5, decimals: 1, label: L('Cible maximale', 'Target to', 'الهدف إلى'), hint: L('3 par défaut (3,5 pour une valve mécanique)', 'Default 3 (3.5 for a mechanical valve)', '3 افتراضيا') },
    { key: 'dose', carry: true, section: 'treatment', type: 'text', maxLength: 200, label: L('Posologie', 'Dose', 'الجرعة') },
    { key: 'nextCheck', section: 'treatment', type: 'date', label: L('Prochain contrôle', 'Next check', 'الفحص القادم') },
    { key: 'bleeding', section: 'notes', type: 'boolean', label: L('Saignement', 'Bleeding', 'نزيف') },
    { key: 'plan', section: 'notes', type: 'text', multiline: true, maxLength: 1000, label: L('Remarques', 'Notes', 'ملاحظات') },
  ],
  computed: [
    { key: 'inRange', section: 'treatment', format: 'text', label: L('Par rapport à la cible', 'Against target', 'مقارنة بالهدف'),
      options: [
        opt('LOW', 'Sous la cible', 'Below target', 'تحت الهدف'),
        opt('IN', 'Dans la cible', 'In range', 'ضمن الهدف'),
        opt('HIGH', 'Au-dessus de la cible', 'Above target', 'فوق الهدف'),
      ],
      compute: (d) => {
        if (!isNum(d.inr)) return null;
        const lo = d.targetMin ?? 2, hi = d.targetMax ?? 3;
        return d.inr < lo ? 'LOW' : d.inr > hi ? 'HIGH' : 'IN';
      } },
  ],
  flags: [
    { key: 'inr_danger', level: 'danger', label: L('INR ≥ 5 : risque hémorragique', 'INR ≥ 5: bleeding risk', 'INR ≥ 5: خطر نزيف'), when: (d) => isNum(d.inr) && d.inr >= 5 },
    { key: 'inr_high', level: 'warning', label: L('INR au-dessus de la cible', 'INR above target', 'INR فوق الهدف'), when: (d) => d.inRange === 'HIGH' && d.inr < 5 },
    { key: 'inr_low', level: 'warning', label: L('INR sous la cible', 'INR below target', 'INR تحت الهدف'), when: (d) => d.inRange === 'LOW' },
    { key: 'bleeding', level: 'danger', label: L('Saignement sous AVK', 'Bleeding on anticoagulant', 'نزيف مع مضاد التخثر'), when: (d) => d.bleeding === true },
  ],
  charts: [{ field: 'inr', normal: { min: 2, max: 3 } }],
  summary: ['inr', 'inRange', 'dose', 'nextCheck'],
};

// ─── Implanted device ─────────────────────────────────────────────────────

const CARDIAC_DEVICE: RecordTypeDef = {
  key: 'CARDIAC_DEVICE',
  module: 'CARDIO',
  label: L('Stimulateur / défibrillateur', 'Pacemaker / defibrillator', 'منظم / مزيل رجفان'),
  sections: { device: S.device, notes: S.notes },
  fields: [
    { key: 'type', carry: true, section: 'device', type: 'select', required: true, label: L('Type', 'Type', 'النوع'), options: [
      opt('PM_SINGLE', 'Stimulateur simple chambre', 'Single-chamber pacemaker', 'منظم أحادي الحجرة'),
      opt('PM_DUAL', 'Stimulateur double chambre', 'Dual-chamber pacemaker', 'منظم ثنائي الحجرة'),
      opt('CRT', 'Resynchronisation (CRT)', 'Resynchronisation (CRT)', 'إعادة التزامن'),
      opt('ICD', 'Défibrillateur (DAI)', 'Defibrillator (ICD)', 'مزيل رجفان مزروع'),
      opt('LOOP', 'Holter implantable', 'Implantable loop recorder', 'مسجل مزروع'),
    ] },
    { key: 'implantedOn', carry: true, section: 'device', type: 'date', label: L('Date d\'implantation', 'Implanted on', 'تاريخ الزرع') },
    { key: 'model', carry: true, section: 'device', type: 'text', maxLength: 120, label: L('Marque et modèle', 'Make and model', 'الشركة والطراز') },
    { key: 'batteryYears', section: 'device', type: 'number', unit: 'ans', min: 0, max: 20, decimals: 1, label: L('Autonomie restante', 'Battery left', 'عمر البطارية المتبقي') },
    { key: 'pacingPct', section: 'device', type: 'number', unit: '%', min: 0, max: 100, decimals: 0, label: L('Taux de stimulation', 'Pacing', 'نسبة التنظيم') },
    { key: 'events', section: 'device', type: 'text', multiline: true, maxLength: 1000, label: L('Événements enregistrés / chocs', 'Recorded events / shocks', 'الأحداث المسجلة / الصدمات') },
    { key: 'nextCheck', section: 'device', type: 'date', label: L('Prochain contrôle', 'Next check', 'الفحص القادم') },
    ...conclusionFields(),
  ],
  flags: [
    { key: 'battery', level: 'warning', label: L('Batterie < 1 an', 'Battery < 1 year', 'البطارية < سنة'), when: (d) => isNum(d.batteryYears) && d.batteryYears < 1 },
  ],
  summary: ['type', 'batteryYears', 'pacingPct', 'nextCheck'],
};

export const CARDIOLOGY_RECORD_TYPES: RecordTypeDef[] = [BP_FOLLOWUP, ECG, ECHO, AF_RISK, INR_CHECK, CARDIAC_DEVICE];
