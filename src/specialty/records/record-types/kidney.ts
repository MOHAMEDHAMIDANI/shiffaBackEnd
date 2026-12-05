/**
 * Kidneys (module KIDNEY: nephrology, internal medicine) and urology (module
 * URO).
 *
 * References (check before relying on them):
 * - eGFR CKD-EPI 2021 (creatinine in mg/L, see endocrinology.ts); KDIGO stages
 *   G1–G5 and albuminuria A1 (< 30 mg/g), A2 (30–300), A3 (> 300). KDIGO risk
 *   (heat map): low, moderate, high, very high.
 * - Haemodialysis: Kt/V ≥ 1.2 per session (3 sessions a week); interdialytic
 *   weight gain above 4 % of dry weight is too much.
 * - IPSS: 7 items 0–5 (0–35): 0–7 mild, 8–19 moderate, 20–35 severe; quality
 *   of life item 0–6.
 * - PSA density = PSA / prostate volume; > 0.15 ng/mL/cc is suspicious. Free /
 *   total PSA < 25 % favours cancer (total 4–10 ng/mL).
 */
import { ageOn } from './engine';
import { ckdEpi2021, ckdStage } from './endocrinology';
import { L, opt, conclusionFields, isNum, round, scaleItem, itemsTotal } from './helpers';
import type { L3, RecordTypeDef, SelectOption } from './types';

const S = {
  labs: L('Biologie', 'Labs', 'التحاليل'),
  stage: L('Stade', 'Stage', 'المرحلة'),
  bp: L('Tension et traitement', 'Blood pressure and treatment', 'الضغط والعلاج'),
  session: L('Séance', 'Session', 'الجلسة'),
  weight: L('Poids', 'Weight', 'الوزن'),
  ipss: L('Symptômes urinaires (dernier mois)', 'Urinary symptoms (last month)', 'الأعراض البولية (الشهر الماضي)'),
  psa: L('PSA', 'PSA', 'PSA'),
  exam: L('Examen', 'Exam', 'الفحص'),
  us: L('Échographie', 'Ultrasound', 'الأشعة الصوتية'),
  notes: L('Conclusion', 'Conclusion', 'الخلاصة'),
};

// ─── Chronic kidney disease ───────────────────────────────────────────────

export function albuminuriaCategory(uacr: unknown): 'A1' | 'A2' | 'A3' | null {
  if (!isNum(uacr)) return null;
  return uacr < 30 ? 'A1' : uacr <= 300 ? 'A2' : 'A3';
}

/** KDIGO 2012 heat map. */
export function kdigoRisk(g: string | null, a: string | null): string | null {
  if (!g) return null;
  const col = a === 'A3' ? 2 : a === 'A2' ? 1 : 0;
  const table: Record<string, string[]> = {
    G1: ['LOW', 'MODERATE', 'HIGH'],
    G2: ['LOW', 'MODERATE', 'HIGH'],
    G3a: ['MODERATE', 'HIGH', 'VERY_HIGH'],
    G3b: ['HIGH', 'VERY_HIGH', 'VERY_HIGH'],
    G4: ['VERY_HIGH', 'VERY_HIGH', 'VERY_HIGH'],
    G5: ['VERY_HIGH', 'VERY_HIGH', 'VERY_HIGH'],
  };
  return table[g]?.[col] ?? null;
}

const CKD_REVIEW: RecordTypeDef = {
  key: 'CKD_REVIEW',
  module: 'KIDNEY',
  label: L('Suivi de maladie rénale chronique', 'Chronic kidney disease review', 'متابعة مرض الكلى المزمن'),
  sections: { labs: S.labs, stage: S.stage, bp: S.bp, notes: S.notes },
  fields: [
    { key: 'cause', section: 'labs', type: 'select', carry: true, label: L('Néphropathie', 'Cause', 'السبب'), options: [
      opt('DIABETES', 'Diabétique', 'Diabetes', 'سكري'), opt('HYPERTENSION', 'Vasculaire / hypertensive', 'High blood pressure', 'ضغط الدم'), opt('GLOMERULAR', 'Glomérulopathie', 'Glomerular disease', 'مرض كبيبي'),
      opt('PKD', 'Polykystose', 'Polycystic kidneys', 'الكلى متعددة الكيسات'), opt('UROLOGIC', 'Uropathie', 'Urinary tract disease', 'مرض المسالك'), opt('UNKNOWN', 'Indéterminée', 'Unknown', 'غير معروف'), opt('OTHER', 'Autre', 'Other', 'أخرى'),
    ] },
    { key: 'creatinine', section: 'labs', type: 'number', unit: 'mg/L', min: 1, max: 200, decimals: 1, required: true, label: L('Créatinine', 'Creatinine', 'الكرياتينين') },
    { key: 'uacr', section: 'labs', type: 'number', unit: 'mg/g', min: 0, max: 20000, decimals: 0, label: L('Albuminurie / créatininurie', 'Urine albumin / creatinine', 'الألبومين / الكرياتينين في البول') },
    { key: 'potassium', section: 'labs', type: 'number', unit: 'mmol/L', min: 1.5, max: 9, decimals: 1, label: L('Kaliémie', 'Potassium', 'البوتاسيوم') },
    { key: 'bicarbonate', section: 'labs', type: 'number', unit: 'mmol/L', min: 5, max: 45, decimals: 0, label: L('Bicarbonates', 'Bicarbonate', 'البيكربونات') },
    { key: 'haemoglobin', section: 'labs', type: 'number', unit: 'g/dL', min: 3, max: 22, decimals: 1, label: L('Hémoglobine', 'Haemoglobin', 'الهيموغلوبين') },
    { key: 'phosphate', section: 'labs', type: 'number', unit: 'mg/L', min: 5, max: 150, decimals: 0, label: L('Phosphore', 'Phosphate', 'الفوسفور') },
    { key: 'pth', section: 'labs', type: 'number', unit: 'pg/mL', min: 1, max: 5000, decimals: 0, label: L('PTH', 'PTH', 'PTH') },
    { key: 'bpSys', section: 'bp', type: 'number', unit: 'mmHg', min: 60, max: 260, decimals: 0, label: L('PA systolique', 'Systolic BP', 'الضغط الانقباضي') },
    { key: 'bpDia', section: 'bp', type: 'number', unit: 'mmHg', min: 30, max: 160, decimals: 0, label: L('PA diastolique', 'Diastolic BP', 'الضغط الانبساطي') },
    { key: 'raasBlocker', section: 'bp', type: 'boolean', carry: true, label: L('IEC / ARA2', 'ACE inhibitor / ARB', 'مثبط ACE / ARB') },
    { key: 'sglt2', section: 'bp', type: 'boolean', carry: true, label: L('Gliflozine (iSGLT2)', 'SGLT2 inhibitor', 'مثبط SGLT2') },
    ...conclusionFields(),
  ],
  computed: [
    { key: 'egfr', section: 'stage', unit: 'mL/min/1,73m²', label: L('DFG (CKD-EPI 2021)', 'eGFR (CKD-EPI 2021)', 'معدل الترشيح'),
      compute: (d, ctx) => ckdEpi2021(d.creatinine, ageOn(ctx.patient.dateOfBirth, ctx.recordedOn), ctx.patient.sex) },
    { key: 'stage', section: 'stage', format: 'text', label: L('Stade KDIGO', 'KDIGO stage', 'مرحلة KDIGO'), compute: (d) => {
      const g = ckdStage(d.egfr);
      const a = albuminuriaCategory(d.uacr);
      return g ? `${g}${a ? ` ${a}` : ''}` : null;
    } },
    { key: 'risk', section: 'stage', format: 'text', label: L('Risque (KDIGO)', 'Risk (KDIGO)', 'الخطر (KDIGO)'), options: [
      opt('LOW', 'Faible', 'Low', 'منخفض'), opt('MODERATE', 'Modéré', 'Moderate', 'متوسط'), opt('HIGH', 'Élevé', 'High', 'مرتفع'), opt('VERY_HIGH', 'Très élevé', 'Very high', 'مرتفع جدًا'),
    ], compute: (d) => kdigoRisk(ckdStage(d.egfr), albuminuriaCategory(d.uacr)) },
  ],
  flags: [
    { key: 'potassium', level: 'danger', label: L('Hyperkaliémie ≥ 6 mmol/L', 'Potassium ≥ 6 mmol/L', 'بوتاسيوم ≥ 6'), when: (d) => (d.potassium ?? 0) >= 6 },
    { key: 'dialysis', level: 'danger', label: L('DFG < 15 : préparer la suppléance (dialyse, greffe)', 'eGFR < 15: prepare dialysis or transplant', 'الترشيح < 15: التحضير للغسيل أو الزرع'), when: (d) => isNum(d.egfr) && d.egfr < 15 },
    { key: 'refer', level: 'warning', label: L('DFG < 30 ou albuminurie A3 : avis néphrologique', 'eGFR < 30 or A3: nephrology opinion', 'الترشيح < 30 أو A3: رأي أخصائي الكلى'), when: (d) => (isNum(d.egfr) && d.egfr < 30 && d.egfr >= 15) || albuminuriaCategory(d.uacr) === 'A3' },
    { key: 'bp', level: 'warning', label: L('PA au-dessus de la cible (< 130/80)', 'BP above target (< 130/80)', 'الضغط فوق الهدف'), when: (d) => (d.bpSys ?? 0) >= 130 || (d.bpDia ?? 0) >= 80 },
    { key: 'anaemia', level: 'info', label: L('Anémie (Hb < 10 g/dL) : bilan martial, ASE à discuter', 'Anaemia (Hb < 10): iron studies, consider ESA', 'فقر الدم: فحص الحديد'), when: (d) => isNum(d.haemoglobin) && d.haemoglobin < 10 },
    { key: 'acidosis', level: 'info', label: L('Acidose (bicarbonates < 22)', 'Acidosis (bicarbonate < 22)', 'حماض (البيكربونات < 22)'), when: (d) => isNum(d.bicarbonate) && d.bicarbonate < 22 },
    { key: 'raas', level: 'info', label: L('Albuminurie sans IEC/ARA2', 'Albuminuria without ACE inhibitor/ARB', 'ألبومين دون مثبط ACE'), when: (d) => ['A2', 'A3'].includes(albuminuriaCategory(d.uacr) ?? '') && d.raasBlocker !== true },
  ],
  charts: [{ field: 'egfr', normal: { min: 60 } }, { field: 'uacr', normal: { max: 30 } }, { field: 'potassium', normal: { min: 3.5, max: 5 } }],
  summary: ['creatinine', 'egfr', 'stage', 'risk', 'potassium'],
};

// ─── Haemodialysis session ────────────────────────────────────────────────

const DIALYSIS_SESSION: RecordTypeDef = {
  key: 'DIALYSIS_SESSION',
  module: 'KIDNEY',
  label: L('Séance d\'hémodialyse', 'Haemodialysis session', 'جلسة غسيل الكلى'),
  sections: { weight: S.weight, session: S.session, notes: S.notes },
  fields: [
    { key: 'dryWeight', section: 'weight', type: 'number', unit: 'kg', min: 20, max: 250, decimals: 1, carry: true, required: true, label: L('Poids sec', 'Dry weight', 'الوزن الجاف') },
    { key: 'weightBefore', section: 'weight', type: 'number', unit: 'kg', min: 20, max: 250, decimals: 1, required: true, label: L('Poids avant séance', 'Weight before', 'الوزن قبل الجلسة') },
    { key: 'weightAfter', section: 'weight', type: 'number', unit: 'kg', min: 20, max: 250, decimals: 1, label: L('Poids après séance', 'Weight after', 'الوزن بعد الجلسة') },
    { key: 'access', section: 'session', type: 'select', carry: true, label: L('Abord', 'Access', 'المنفذ'), options: [
      opt('FAV', 'Fistule artério-veineuse', 'AV fistula', 'ناسور شرياني وريدي'), opt('GRAFT', 'Pontage', 'Graft', 'طعم'), opt('CATHETER', 'Cathéter', 'Catheter', 'قسطرة'),
    ] },
    { key: 'duration', section: 'session', type: 'number', unit: 'min', min: 30, max: 600, decimals: 0, label: L('Durée', 'Duration', 'المدة') },
    { key: 'bpBefore', section: 'session', type: 'number', unit: 'mmHg', min: 50, max: 260, decimals: 0, label: L('PA systolique avant', 'Systolic BP before', 'الضغط قبل') },
    { key: 'bpMin', section: 'session', type: 'number', unit: 'mmHg', min: 40, max: 260, decimals: 0, label: L('PA systolique la plus basse', 'Lowest systolic BP', 'أدنى ضغط') },
    { key: 'ktv', section: 'session', type: 'number', min: 0.2, max: 4, decimals: 2, label: L('Kt/V', 'Kt/V', 'Kt/V') },
    { key: 'incidents', section: 'session', type: 'multi', label: L('Incidents', 'Incidents', 'الحوادث'), options: [
      opt('HYPOTENSION', 'Hypotension', 'Low blood pressure', 'هبوط الضغط'), opt('CRAMPS', 'Crampes', 'Cramps', 'تشنجات'), opt('ACCESS', 'Problème d\'abord', 'Access problem', 'مشكلة في المنفذ'),
      opt('FEVER', 'Fièvre / frissons', 'Fever / chills', 'حمى'), opt('CHEST_PAIN', 'Douleur thoracique', 'Chest pain', 'ألم صدري'), opt('CLOTTING', 'Coagulation du circuit', 'Circuit clotting', 'تخثر الدائرة'),
    ] },
    { key: 'notes', section: 'notes', type: 'text', multiline: true, maxLength: 1000, label: L('Remarques', 'Notes', 'ملاحظات') },
  ],
  computed: [
    { key: 'idwg', section: 'weight', unit: 'kg', signed: true, decimals: 1, label: L('Prise de poids interdialytique', 'Weight gain since last session', 'زيادة الوزن بين الجلسات'),
      compute: (d) => (isNum(d.weightBefore) && isNum(d.dryWeight) ? round(d.weightBefore - d.dryWeight, 1) : null) },
    { key: 'idwgPct', section: 'weight', unit: '%', decimals: 1, label: L('Prise de poids (% du poids sec)', 'Weight gain (% of dry weight)', 'الزيادة (% من الوزن الجاف)'),
      compute: (d) => (isNum(d.idwg) && isNum(d.dryWeight) && d.dryWeight > 0 ? round((d.idwg / d.dryWeight) * 100, 1) : null) },
    { key: 'ultrafiltration', section: 'weight', unit: 'kg', decimals: 1, label: L('Perte de poids de la séance', 'Fluid removed', 'السوائل المزالة'),
      compute: (d) => (isNum(d.weightBefore) && isNum(d.weightAfter) ? round(d.weightBefore - d.weightAfter, 1) : null) },
  ],
  flags: [
    { key: 'idwg', level: 'warning', label: L('Prise de poids > 4 % du poids sec : restriction hydrosodée', 'Weight gain > 4 % of dry weight: limit fluids and salt', 'زيادة > 4 %: تقليل السوائل والملح'), when: (d) => (d.idwgPct ?? 0) > 4 },
    { key: 'ktv', level: 'warning', label: L('Dialyse insuffisante (Kt/V < 1,2)', 'Under-dialysis (Kt/V < 1.2)', 'غسيل غير كافٍ'), when: (d) => isNum(d.ktv) && d.ktv < 1.2 },
    { key: 'hypotension', level: 'warning', label: L('Hypotension per-dialytique : réévaluer le poids sec', 'Low BP during dialysis: review dry weight', 'هبوط الضغط أثناء الغسيل: مراجعة الوزن الجاف'),
      when: (d) => (d.incidents ?? []).includes('HYPOTENSION') || (isNum(d.bpMin) && d.bpMin < 90) },
    { key: 'fever', level: 'danger', label: L('Fièvre en dialyse : hémocultures (infection d\'abord ?)', 'Fever on dialysis: blood cultures (access infection?)', 'حمى أثناء الغسيل: زرع الدم'), when: (d) => (d.incidents ?? []).includes('FEVER') },
  ],
  charts: [{ field: 'weightBefore' }, { field: 'idwgPct', normal: { max: 4 } }, { field: 'ktv', normal: { min: 1.2 } }],
  summary: ['weightBefore', 'idwg', 'ultrafiltration', 'ktv'],
};

// ─── Urology: IPSS ────────────────────────────────────────────────────────

const freq = (n: number) => [
  ['Jamais', 'Not at all', 'أبدًا'], ['Moins d\'1 fois sur 5', 'Less than 1 time in 5', 'أقل من مرة في 5'], ['Moins d\'1 fois sur 2', 'Less than half the time', 'أقل من النصف'],
  ['Environ 1 fois sur 2', 'About half the time', 'حوالي النصف'], ['Plus d\'1 fois sur 2', 'More than half the time', 'أكثر من النصف'], ['Presque toujours', 'Almost always', 'تقريبًا دائمًا'],
].slice(0, n).map(([fr, en, ar], i) => opt(String(i), `${i} · ${fr}`, `${i} · ${en}`, `${i} · ${ar}`));
const ipss = (key: string, label: L3, options?: SelectOption[]) => scaleItem(key, 'ipss', label, options ?? freq(6));

const IPSS_ITEMS = [
  ipss('ipss1', L('Vidange incomplète de la vessie', 'Incomplete emptying', 'عدم إفراغ المثانة بالكامل')),
  ipss('ipss2', L('Besoin d\'uriner à nouveau moins de 2 h après', 'Urinating again within 2 hours', 'التبول مجددًا خلال ساعتين')),
  ipss('ipss3', L('Jet interrompu', 'Stopping and starting', 'تقطع البول')),
  ipss('ipss4', L('Difficulté à se retenir', 'Urgency', 'صعوبة حبس البول')),
  ipss('ipss5', L('Jet faible', 'Weak stream', 'ضعف تدفق البول')),
  ipss('ipss6', L('Poussée pour commencer', 'Straining', 'الدفع لبدء التبول')),
  ipss('ipss7', L('Levers la nuit pour uriner', 'Getting up at night to urinate', 'الاستيقاظ ليلًا للتبول'), [0, 1, 2, 3, 4, 5].map((n) => opt(String(n), n === 5 ? '5 fois ou plus' : `${n} fois`, n === 5 ? '5 times or more' : `${n} time${n === 1 ? '' : 's'}`, n === 5 ? '5 مرات أو أكثر' : `${n} مرات`))),
];

const IPSS: RecordTypeDef = {
  key: 'IPSS',
  module: 'URO',
  label: L('Symptômes prostatiques (IPSS)', 'Prostate symptoms (IPSS)', 'أعراض البروستاتا (IPSS)'),
  sections: { ipss: S.ipss, notes: S.notes },
  fields: [
    ...IPSS_ITEMS,
    scaleItem('qol', 'ipss', L('Si vous deviez vivre le reste de votre vie avec ces troubles urinaires', 'If you had to spend the rest of your life like this', 'لو اضطررت للعيش هكذا بقية حياتك'), [
      ['Ravi', 'Delighted', 'مسرور جدًا'], ['Content', 'Pleased', 'راضٍ'], ['Plutôt satisfait', 'Mostly satisfied', 'راضٍ غالبًا'], ['Partagé', 'Mixed', 'متردد'], ['Plutôt insatisfait', 'Mostly dissatisfied', 'غير راضٍ غالبًا'], ['Malheureux', 'Unhappy', 'غير سعيد'], ['Très malheureux', 'Terrible', 'تعيس جدًا'],
    ].map(([fr, en, ar], i) => opt(String(i), `${i} · ${fr}`, `${i} · ${en}`, `${i} · ${ar}`))),
    ...conclusionFields(),
  ],
  computed: [
    { key: 'ipss', section: 'ipss', label: L('Score IPSS (/35)', 'IPSS score (/35)', 'نتيجة IPSS (/35)'), compute: (d) => itemsTotal(d, IPSS_ITEMS.map((i) => i.key)) },
    { key: 'severity', section: 'ipss', format: 'text', label: L('Sévérité', 'Severity', 'الشدة'), options: [
      opt('MILD', 'Légers (0-7)', 'Mild (0-7)', 'خفيفة'), opt('MODERATE', 'Modérés (8-19)', 'Moderate (8-19)', 'متوسطة'), opt('SEVERE', 'Sévères (20-35)', 'Severe (20-35)', 'شديدة'),
    ], compute: (d) => (!isNum(d.ipss) ? null : d.ipss <= 7 ? 'MILD' : d.ipss <= 19 ? 'MODERATE' : 'SEVERE') },
  ],
  flags: [
    { key: 'severe', level: 'warning', label: L('Symptômes sévères : bilan (débitmétrie, résidu, PSA)', 'Severe symptoms: flow rate, residual volume, PSA', 'أعراض شديدة: قياس التدفق والبقايا وPSA'), when: (d) => d.severity === 'SEVERE' },
  ],
  charts: [{ field: 'ipss', normal: { max: 7 } }],
  summary: ['ipss', 'severity', 'qol'],
};

// ─── Urology: PSA and prostate ────────────────────────────────────────────

const PROSTATE_FOLLOWUP: RecordTypeDef = {
  key: 'PROSTATE_FOLLOWUP',
  module: 'URO',
  attachments: true,
  label: L('PSA et prostate', 'PSA and prostate', 'PSA والبروستاتا'),
  sections: { psa: S.psa, exam: S.exam, us: S.us, notes: S.notes },
  fields: [
    { key: 'psa', section: 'psa', type: 'number', unit: 'ng/mL', min: 0, max: 10000, decimals: 2, required: true, label: L('PSA total', 'Total PSA', 'PSA الكلي') },
    { key: 'freePsa', section: 'psa', type: 'number', unit: 'ng/mL', min: 0, max: 1000, decimals: 2, label: L('PSA libre', 'Free PSA', 'PSA الحر') },
    { key: 'dre', section: 'exam', type: 'select', label: L('Toucher rectal', 'Rectal exam', 'الفحص الشرجي'), options: [
      opt('NORMAL', 'Normal', 'Normal', 'طبيعي'), opt('ENLARGED', 'Hypertrophie bénigne', 'Enlarged, benign feel', 'تضخم حميد'), opt('SUSPICIOUS', 'Nodule / induration suspecte', 'Suspicious nodule', 'عقدة مشبوهة'), opt('NOT_DONE', 'Non fait', 'Not done', 'لم يجر'),
    ] },
    { key: 'volume', section: 'us', type: 'number', unit: 'mL', min: 5, max: 400, decimals: 0, label: L('Volume prostatique', 'Prostate volume', 'حجم البروستاتا') },
    { key: 'residual', section: 'us', type: 'number', unit: 'mL', min: 0, max: 3000, decimals: 0, label: L('Résidu post-mictionnel', 'Post-void residual', 'البول المتبقي') },
    { key: 'kidneys', section: 'us', type: 'bilateral', label: L('Reins', 'Kidneys', 'الكليتان'), of: { type: 'select', options: [
      opt('NORMAL', 'Normal', 'Normal', 'طبيعية'), opt('HYDRONEPHROSIS', 'Dilatation', 'Hydronephrosis', 'استسقاء'), opt('STONE', 'Lithiase', 'Stone', 'حصاة'), opt('CYST', 'Kyste', 'Cyst', 'كيس'), opt('MASS', 'Masse', 'Mass', 'كتلة'),
    ] } },
    { key: 'treatment', section: 'notes', type: 'text', carry: true, maxLength: 300, label: L('Traitement', 'Treatment', 'العلاج') },
    ...conclusionFields(),
  ],
  computed: [
    { key: 'freeRatio', section: 'psa', unit: '%', decimals: 0, label: L('PSA libre / total', 'Free / total PSA', 'نسبة PSA الحر'),
      compute: (d) => (isNum(d.psa) && isNum(d.freePsa) && d.psa > 0 ? round((d.freePsa / d.psa) * 100, 0) : null) },
    { key: 'density', section: 'us', decimals: 2, label: L('Densité du PSA', 'PSA density', 'كثافة PSA'),
      compute: (d) => (isNum(d.psa) && isNum(d.volume) && d.volume > 0 ? round(d.psa / d.volume, 2) : null) },
  ],
  flags: [
    { key: 'dre', level: 'danger', label: L('Toucher rectal suspect : IRM prostatique et biopsies', 'Suspicious rectal exam: prostate MRI and biopsy', 'فحص شرجي مشبوه: رنين وخزعة'), when: (d) => d.dre === 'SUSPICIOUS' },
    { key: 'kidneyMass', level: 'danger', label: L('Masse rénale : scanner', 'Kidney mass: CT scan', 'كتلة كلوية: أشعة مقطعية'), when: (d) => d.kidneys?.right === 'MASS' || d.kidneys?.left === 'MASS' },
    { key: 'psaHigh', level: 'warning', label: L('PSA > 4 ng/mL : contrôle et IRM à discuter', 'PSA > 4 ng/mL: recheck, consider MRI', 'PSA > 4: إعادة الفحص ومناقشة الرنين'), when: (d) => (d.psa ?? 0) > 4 },
    { key: 'density', level: 'warning', label: L('Densité du PSA > 0,15', 'PSA density > 0.15', 'كثافة PSA > 0.15'), when: (d) => (d.density ?? 0) > 0.15 },
    { key: 'freeRatio', level: 'info', label: L('PSA libre / total < 25 %', 'Free / total PSA < 25 %', 'نسبة PSA الحر < 25 %'), when: (d) => isNum(d.freeRatio) && d.freeRatio < 25 && (d.psa ?? 0) >= 4 && (d.psa ?? 0) <= 10 },
    { key: 'retention', level: 'warning', label: L('Résidu > 150 mL : rétention chronique', 'Residual > 150 mL: chronic retention', 'بقايا > 150 مل: احتباس مزمن'), when: (d) => (d.residual ?? 0) > 150 },
    { key: 'hydronephrosis', level: 'warning', label: L('Dilatation des cavités rénales', 'Hydronephrosis', 'استسقاء الكلية'), when: (d) => d.kidneys?.right === 'HYDRONEPHROSIS' || d.kidneys?.left === 'HYDRONEPHROSIS' },
  ],
  charts: [{ field: 'psa', normal: { max: 4 } }, { field: 'volume' }, { field: 'residual', normal: { max: 50 } }],
  summary: ['psa', 'freeRatio', 'volume', 'dre'],
};

export const KIDNEY_RECORD_TYPES: RecordTypeDef[] = [CKD_REVIEW, DIALYSIS_SESSION];
export const URO_RECORD_TYPES: RecordTypeDef[] = [IPSS, PROSTATE_FOLLOWUP];
