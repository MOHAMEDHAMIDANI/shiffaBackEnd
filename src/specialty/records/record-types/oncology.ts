/**
 * Cancer care (module ONCO: medical oncology, haematology, radiotherapy): the
 * cancer follow-up (episode: site, TNM, stage, intent), chemotherapy cycles
 * with body surface area and toxicity, radiotherapy course, and response
 * assessment.
 *
 * References (check before relying on them):
 * - Body surface area (Mosteller) = √(height cm × weight kg / 3600).
 * - Before a chemotherapy cycle (usual thresholds, protocol-specific):
 *   neutrophils ≥ 1.5 G/L and platelets ≥ 100 G/L.
 * - Toxicity grades follow CTCAE (1 mild … 4 life-threatening, 5 death).
 * - ECOG performance status 0–4. Response: RECIST 1.1 (CR, PR, SD, PD).
 * Stage grouping depends on the cancer site, so the doctor chooses it.
 */
import { addDays, daysBetween } from './engine';
import { L, opt, conclusionFields, isNum, round } from './helpers';
import type { EpisodeKindDef, RecordTypeDef, SelectOption } from './types';

const S = {
  cycle: L('Cure', 'Cycle', 'الدورة'),
  body: L('Poids et surface corporelle', 'Weight and body surface area', 'الوزن والمساحة السطحية'),
  blood: L('Numération avant cure', 'Blood count before the cycle', 'تعداد الدم قبل الدورة'),
  tox: L('Tolérance', 'Side effects', 'التحمل'),
  rt: L('Radiothérapie', 'Radiotherapy', 'العلاج الإشعاعي'),
  response: L('Évaluation', 'Assessment', 'التقييم'),
  notes: L('Conclusion', 'Conclusion', 'الخلاصة'),
};

export const ECOG: SelectOption[] = [
  opt('0', '0 · Activité normale', '0 · Fully active', '0 · نشاط كامل'),
  opt('1', '1 · Symptômes, travail léger possible', '1 · Light work possible', '1 · عمل خفيف ممكن'),
  opt('2', '2 · Autonome, alité < 50 % du jour', '2 · Self-care, in bed < half the day', '2 · يعتني بنفسه، في السرير < نصف اليوم'),
  opt('3', '3 · Alité > 50 % du jour', '3 · In bed > half the day', '3 · في السرير > نصف اليوم'),
  opt('4', '4 · Grabataire', '4 · Bedbound', '4 · طريح الفراش'),
];

const CANCER_SITES: SelectOption[] = [
  opt('BREAST', 'Sein', 'Breast', 'الثدي'), opt('COLORECTAL', 'Côlon-rectum', 'Bowel', 'القولون والمستقيم'), opt('LUNG', 'Poumon', 'Lung', 'الرئة'),
  opt('PROSTATE', 'Prostate', 'Prostate', 'البروستاتا'), opt('STOMACH', 'Estomac', 'Stomach', 'المعدة'), opt('LIVER', 'Foie', 'Liver', 'الكبد'),
  opt('PANCREAS', 'Pancréas', 'Pancreas', 'البنكرياس'), opt('BLADDER', 'Vessie', 'Bladder', 'المثانة'), opt('KIDNEY', 'Rein', 'Kidney', 'الكلية'),
  opt('THYROID', 'Thyroïde', 'Thyroid', 'الغدة الدرقية'), opt('CERVIX', 'Col de l\'utérus', 'Cervix', 'عنق الرحم'), opt('OVARY', 'Ovaire', 'Ovary', 'المبيض'),
  opt('UTERUS', 'Endomètre', 'Womb (endometrium)', 'بطانة الرحم'), opt('HEAD_NECK', 'ORL (tête et cou)', 'Head and neck', 'الرأس والعنق'),
  opt('NASOPHARYNX', 'Cavum', 'Nasopharynx', 'البلعوم الأنفي'), opt('BRAIN', 'Système nerveux central', 'Brain', 'الدماغ'),
  opt('LYMPHOMA', 'Lymphome', 'Lymphoma', 'ليمفوما'), opt('LEUKAEMIA', 'Leucémie', 'Leukaemia', 'ابيضاض الدم'), opt('MYELOMA', 'Myélome', 'Myeloma', 'الورم النقوي'),
  opt('SARCOMA', 'Sarcome', 'Sarcoma', 'ساركوما'), opt('SKIN', 'Peau / mélanome', 'Skin / melanoma', 'الجلد / الميلانوما'), opt('OTHER', 'Autre', 'Other', 'أخرى'),
];

const tnm = (prefix: 'T' | 'N' | 'M', values: string[]) => values.map((v) => opt(`${prefix}${v}`, `${prefix}${v}`, `${prefix}${v}`, `${prefix}${v}`));

export const CANCER_EPISODE: EpisodeKindDef = {
  key: 'CANCER',
  module: 'ONCO',
  startField: 'diagnosisDate',
  label: L('Cancer', 'Cancer', 'السرطان'),
  fields: [
    { key: 'site', type: 'select', required: true, options: CANCER_SITES, label: L('Localisation', 'Cancer site', 'الموضع') },
    { key: 'histology', type: 'text', maxLength: 200, label: L('Histologie', 'Histology', 'النسيج'), hint: L('Adénocarcinome, carcinome canalaire infiltrant…', 'Adenocarcinoma, invasive ductal carcinoma…', 'سرطانة غدية…') },
    { key: 'diagnosisDate', type: 'date', required: true, label: L('Date du diagnostic (histologique)', 'Date of diagnosis (pathology)', 'تاريخ التشخيص') },
    { key: 't', type: 'select', options: tnm('T', ['x', 'is', '0', '1', '2', '3', '4']), label: L('T', 'T', 'T') },
    { key: 'n', type: 'select', options: tnm('N', ['x', '0', '1', '2', '3']), label: L('N', 'N', 'N') },
    { key: 'm', type: 'select', options: tnm('M', ['x', '0', '1']), label: L('M', 'M', 'M') },
    { key: 'stage', type: 'select', label: L('Stade', 'Stage', 'المرحلة'), options: ['0', 'I', 'II', 'III', 'IV'].map((s) => opt(s, `Stade ${s}`, `Stage ${s}`, `المرحلة ${s}`)) },
    { key: 'markers', type: 'text', maxLength: 200, label: L('Biomarqueurs', 'Biomarkers', 'المؤشرات الحيوية'), hint: L('RH+, HER2-, EGFR muté, KRAS…', 'ER+, HER2-, EGFR mutated, KRAS…', 'RH+، HER2-…') },
    { key: 'intent', type: 'select', label: L('Objectif du traitement', 'Treatment goal', 'هدف العلاج'), options: [
      opt('CURATIVE', 'Curatif', 'Curative', 'شفائي'), opt('ADJUVANT', 'Adjuvant', 'Adjuvant', 'مساعد'), opt('NEOADJUVANT', 'Néoadjuvant', 'Neoadjuvant', 'قبل الجراحة'), opt('PALLIATIVE', 'Palliatif', 'Palliative', 'تلطيفي'),
    ] },
    { key: 'ecog', type: 'select', options: ECOG, label: L('État général (ECOG) au diagnostic', 'Performance status (ECOG) at diagnosis', 'الحالة العامة (ECOG)') },
    { key: 'mdt', type: 'boolean', label: L('Dossier présenté en RCP', 'Discussed at a tumour board', 'نوقش في اجتماع متعدد التخصصات') },
    { key: 'plan', type: 'text', multiline: true, maxLength: 1000, label: L('Plan de traitement', 'Treatment plan', 'خطة العلاج') },
  ],
  computed: [
    { key: 'monthsSince', label: L('Mois depuis le diagnostic', 'Months since diagnosis', 'الأشهر منذ التشخيص'),
      compute: (d) => (d.diagnosisDate ? Math.max(0, Math.floor(daysBetween(d.diagnosisDate, new Date().toISOString().slice(0, 10)) / 30.44)) : null) },
  ],
  flags: [
    { key: 'mdt', level: 'warning', label: L('Pas encore présenté en RCP', 'Not yet discussed at a tumour board', 'لم يناقش بعد في الاجتماع'), when: (d) => d.mdt !== true },
    { key: 'metastatic', level: 'info', label: L('Maladie métastatique', 'Metastatic disease', 'مرض نقيلي'), when: (d) => d.m === 'M1' || d.stage === 'IV' },
  ],
  closeStatuses: [
    opt('REMISSION', 'Rémission complète, fin de traitement', 'Complete remission, treatment over', 'هدأة كاملة'),
    opt('TRANSFERRED', 'Suivi ailleurs', 'Followed elsewhere', 'متابعة في مكان آخر'),
    opt('DECEASED', 'Décès', 'Died', 'وفاة'),
    opt('LOST', 'Perdu de vue', 'Lost to follow-up', 'انقطاع المتابعة'),
  ],
  banner: (d) => {
    const site = CANCER_SITES.find((o) => o.value === d.site)?.label;
    if (!site) return null;
    const tnmText = [d.t, d.n, d.m].filter(Boolean).join(' ');
    const make = (lang: 'fr' | 'en' | 'ar', stageWord: string) =>
      [site[lang], tnmText, d.stage ? `${stageWord} ${d.stage}` : ''].filter(Boolean).join(' · ');
    return { fr: make('fr', 'stade'), en: make('en', 'stage'), ar: make('ar', 'المرحلة') };
  },
};

// ─── Chemotherapy cycle ───────────────────────────────────────────────────

export function bsaMosteller(heightCm: unknown, weightKg: unknown): number | null {
  if (!isNum(heightCm) || !isNum(weightKg) || heightCm <= 0 || weightKg <= 0) return null;
  return round(Math.sqrt((heightCm * weightKg) / 3600), 2);
}

const GRADE: SelectOption[] = [
  opt('0', '0', '0', '0'), opt('1', '1 · Léger', '1 · Mild', '1 · خفيف'), opt('2', '2 · Modéré', '2 · Moderate', '2 · متوسط'), opt('3', '3 · Sévère', '3 · Severe', '3 · شديد'), opt('4', '4 · Menace vitale', '4 · Life-threatening', '4 · مهدد للحياة'),
];
const TOXICITIES: Array<[string, string, string, string]> = [
  ['toxNausea', 'Nausées / vomissements', 'Nausea / vomiting', 'غثيان / قيء'],
  ['toxDiarrhoea', 'Diarrhée', 'Diarrhoea', 'إسهال'],
  ['toxMucositis', 'Mucite', 'Mouth sores', 'التهاب الأغشية المخاطية'],
  ['toxNeuropathy', 'Neuropathie', 'Nerve damage (tingling)', 'اعتلال الأعصاب'],
  ['toxFatigue', 'Fatigue', 'Tiredness', 'التعب'],
  ['toxSkin', 'Peau / syndrome main-pied', 'Skin / hand-foot', 'الجلد / اليد والقدم'],
];

const CHEMO_CYCLE: RecordTypeDef = {
  key: 'CHEMO_CYCLE',
  module: 'ONCO',
  episodeKind: 'CANCER',
  label: L('Cure de chimiothérapie', 'Chemotherapy cycle', 'دورة العلاج الكيميائي'),
  sections: { cycle: S.cycle, body: S.body, blood: S.blood, tox: S.tox, notes: S.notes },
  fields: [
    { key: 'protocol', section: 'cycle', type: 'text', carry: true, required: true, maxLength: 120, label: L('Protocole', 'Regimen', 'البروتوكول'), hint: L('FOLFOX, AC-T, carboplatine-paclitaxel…', 'FOLFOX, AC-T, carboplatin-paclitaxel…', 'FOLFOX، AC-T…') },
    { key: 'cycle', section: 'cycle', type: 'number', min: 1, max: 100, decimals: 0, required: true, label: L('Cure n°', 'Cycle no.', 'رقم الدورة') },
    { key: 'plannedCycles', section: 'cycle', type: 'number', min: 1, max: 100, decimals: 0, carry: true, label: L('Nombre de cures prévues', 'Planned cycles', 'عدد الدورات المقررة') },
    { key: 'intervalDays', section: 'cycle', type: 'number', min: 1, max: 90, decimals: 0, carry: true, label: L('Intervalle entre cures (jours)', 'Days between cycles', 'الفاصل بين الدورات (أيام)') },
    { key: 'decision', section: 'cycle', type: 'select', required: true, label: L('Décision', 'Decision', 'القرار'), options: [
      opt('GIVEN', 'Cure administrée', 'Given', 'أعطيت'), opt('REDUCED', 'Administrée à dose réduite', 'Given at a lower dose', 'أعطيت بجرعة مخفضة'), opt('DELAYED', 'Reportée', 'Delayed', 'أجلت'), opt('STOPPED', 'Traitement arrêté', 'Treatment stopped', 'أوقف العلاج'),
    ] },
    { key: 'doseReduction', section: 'cycle', type: 'number', unit: '%', min: 0, max: 90, decimals: 0, label: L('Réduction de dose', 'Dose reduction', 'تخفيض الجرعة'), showIf: { field: 'decision', in: ['REDUCED'] } },
    { key: 'weight', section: 'body', type: 'number', unit: 'kg', min: 2, max: 300, decimals: 1, required: true, label: L('Poids', 'Weight', 'الوزن') },
    { key: 'height', section: 'body', type: 'number', unit: 'cm', min: 40, max: 230, decimals: 0, carry: true, required: true, label: L('Taille', 'Height', 'الطول') },
    { key: 'ecog', section: 'body', type: 'select', options: ECOG, label: L('État général (ECOG)', 'Performance status (ECOG)', 'الحالة العامة (ECOG)') },
    { key: 'neutrophils', section: 'blood', type: 'number', unit: 'G/L', min: 0, max: 100, decimals: 2, label: L('Polynucléaires neutrophiles', 'Neutrophils', 'العدلات') },
    { key: 'platelets', section: 'blood', type: 'number', unit: 'G/L', min: 0, max: 2000, decimals: 0, label: L('Plaquettes', 'Platelets', 'الصفائح') },
    { key: 'haemoglobin', section: 'blood', type: 'number', unit: 'g/dL', min: 3, max: 22, decimals: 1, label: L('Hémoglobine', 'Haemoglobin', 'الهيموغلوبين') },
    { key: 'creatinine', section: 'blood', type: 'number', unit: 'mg/L', min: 1, max: 200, decimals: 1, label: L('Créatinine', 'Creatinine', 'الكرياتينين') },
    ...TOXICITIES.map(([key, fr, en, ar]) => ({ key, section: 'tox', type: 'select' as const, display: 'scale' as const, options: GRADE, label: L(fr, en, ar) })),
    { key: 'febrileNeutropenia', section: 'tox', type: 'boolean', label: L('Neutropénie fébrile depuis la cure précédente', 'Fever with low neutrophils since last cycle', 'حمى مع نقص العدلات منذ الدورة السابقة') },
    ...conclusionFields(),
  ],
  computed: [
    { key: 'bsa', section: 'body', unit: 'm²', decimals: 2, label: L('Surface corporelle (Mosteller)', 'Body surface area (Mosteller)', 'المساحة السطحية للجسم'), compute: (d) => bsaMosteller(d.height, d.weight) },
    { key: 'maxGrade', section: 'tox', label: L('Toxicité maximale (grade)', 'Worst side effect (grade)', 'أعلى درجة سمية'),
      compute: (d) => { const g = TOXICITIES.map(([k]) => Number(d[k])).filter((x) => Number.isFinite(x)); return g.length ? Math.max(...g) : null; } },
    { key: 'nextCycle', section: 'cycle', format: 'text', label: L('Prochaine cure prévue', 'Next cycle due', 'الدورة القادمة'),
      compute: (d, ctx) => (isNum(d.intervalDays) && ['GIVEN', 'REDUCED'].includes(d.decision) && !(isNum(d.plannedCycles) && isNum(d.cycle) && d.cycle >= d.plannedCycles) ? addDays(ctx.recordedOn, d.intervalDays) : null) },
  ],
  flags: [
    { key: 'neutropenia', level: 'danger', label: L('Neutrophiles < 1,5 G/L : cure à reporter', 'Neutrophils < 1.5: delay the cycle', 'العدلات < 1.5: تأجيل الدورة'),
      when: (d) => isNum(d.neutrophils) && d.neutrophils < 1.5 && ['GIVEN', 'REDUCED'].includes(d.decision) },
    { key: 'platelets', level: 'danger', label: L('Plaquettes < 100 G/L : cure à reporter', 'Platelets < 100: delay the cycle', 'الصفائح < 100: تأجيل الدورة'),
      when: (d) => isNum(d.platelets) && d.platelets < 100 && ['GIVEN', 'REDUCED'].includes(d.decision) },
    { key: 'febrile', level: 'danger', label: L('Neutropénie fébrile : réduction de dose / G-CSF', 'Febrile neutropenia: lower dose / G-CSF', 'نقص العدلات الحموي: تخفيض الجرعة'), when: (d) => d.febrileNeutropenia === true },
    { key: 'grade3', level: 'warning', label: L('Toxicité de grade ≥ 3', 'Grade ≥ 3 side effect', 'سمية درجة ≥ 3'), when: (d) => (d.maxGrade ?? 0) >= 3 },
  ],
  charts: [{ field: 'weight' }, { field: 'neutrophils', normal: { min: 1.5 } }, { field: 'platelets', normal: { min: 100 } }],
  summary: ['protocol', 'cycle', 'decision', 'bsa', 'maxGrade'],
};

// ─── Radiotherapy course ──────────────────────────────────────────────────

const RADIOTHERAPY: RecordTypeDef = {
  key: 'RADIOTHERAPY',
  module: 'ONCO',
  episodeKind: 'CANCER',
  label: L('Radiothérapie', 'Radiotherapy', 'العلاج الإشعاعي'),
  sections: { rt: S.rt, tox: S.tox, notes: S.notes },
  fields: [
    { key: 'target', section: 'rt', type: 'text', required: true, maxLength: 120, label: L('Volume irradié', 'Treated area', 'المنطقة المعالجة') },
    { key: 'technique', section: 'rt', type: 'select', label: L('Technique', 'Technique', 'التقنية'), options: [
      opt('3D', 'Conformationnelle 3D', '3D conformal', 'ثلاثي الأبعاد'), opt('IMRT', 'RCMI / VMAT', 'IMRT / VMAT', 'IMRT / VMAT'), opt('SBRT', 'Stéréotaxie', 'Stereotactic', 'التجسيم'), opt('BRACHY', 'Curiethérapie', 'Brachytherapy', 'المعالجة الكثبية'),
    ] },
    { key: 'totalDose', section: 'rt', type: 'number', unit: 'Gy', min: 1, max: 120, decimals: 1, required: true, label: L('Dose totale prescrite', 'Total prescribed dose', 'الجرعة الكلية') },
    { key: 'fractions', section: 'rt', type: 'number', min: 1, max: 60, decimals: 0, required: true, label: L('Nombre de fractions', 'Number of fractions', 'عدد الجلسات') },
    { key: 'fractionsDone', section: 'rt', type: 'number', min: 0, max: 60, decimals: 0, label: L('Fractions réalisées', 'Fractions given', 'الجلسات المنجزة') },
    { key: 'concurrentChemo', section: 'rt', type: 'boolean', label: L('Chimiothérapie concomitante', 'Chemotherapy at the same time', 'علاج كيميائي متزامن') },
    { key: 'skinReaction', section: 'tox', type: 'select', display: 'scale', options: GRADE, label: L('Radiodermite', 'Skin reaction', 'التهاب الجلد الإشعاعي') },
    { key: 'mucosalReaction', section: 'tox', type: 'select', display: 'scale', options: GRADE, label: L('Mucite / œsophagite', 'Mouth / gullet soreness', 'التهاب الأغشية المخاطية') },
    { key: 'interruption', section: 'tox', type: 'number', min: 0, max: 100, decimals: 0, label: L('Jours d\'interruption', 'Days of interruption', 'أيام التوقف') },
    ...conclusionFields(),
  ],
  computed: [
    { key: 'dosePerFraction', section: 'rt', unit: 'Gy', decimals: 2, label: L('Dose par fraction', 'Dose per fraction', 'الجرعة لكل جلسة'),
      compute: (d) => (isNum(d.totalDose) && isNum(d.fractions) && d.fractions > 0 ? round(d.totalDose / d.fractions, 2) : null) },
    { key: 'doseGiven', section: 'rt', unit: 'Gy', decimals: 1, label: L('Dose délivrée', 'Dose given so far', 'الجرعة المعطاة'),
      compute: (d) => (isNum(d.dosePerFraction) && isNum(d.fractionsDone) ? round(d.dosePerFraction * d.fractionsDone, 1) : null) },
  ],
  flags: [
    { key: 'grade3', level: 'warning', label: L('Réaction de grade ≥ 3', 'Grade ≥ 3 reaction', 'تفاعل درجة ≥ 3'), when: (d) => Number(d.skinReaction) >= 3 || Number(d.mucosalReaction) >= 3 },
    { key: 'interruption', level: 'warning', label: L('Interruption > 5 jours : impact sur le contrôle tumoral', 'Break of more than 5 days: may reduce effect', 'توقف > 5 أيام: قد يقلل الفعالية'), when: (d) => (d.interruption ?? 0) > 5 },
  ],
  summary: ['target', 'totalDose', 'fractions', 'fractionsDone'],
};

// ─── Response assessment ──────────────────────────────────────────────────

const ONCO_REVIEW: RecordTypeDef = {
  key: 'ONCO_REVIEW',
  module: 'ONCO',
  episodeKind: 'CANCER',
  attachments: true,
  label: L('Évaluation de la réponse', 'Response assessment', 'تقييم الاستجابة'),
  sections: { response: S.response, notes: S.notes },
  fields: [
    { key: 'ecog', section: 'response', type: 'select', options: ECOG, label: L('État général (ECOG)', 'Performance status (ECOG)', 'الحالة العامة (ECOG)') },
    { key: 'imaging', section: 'response', type: 'text', maxLength: 200, label: L('Imagerie', 'Imaging', 'التصوير'), hint: L('Scanner TAP du 12/03, TEP…', 'CT chest-abdomen-pelvis, PET…', 'أشعة مقطعية…') },
    { key: 'response', section: 'response', type: 'select', label: L('Réponse (RECIST)', 'Response (RECIST)', 'الاستجابة (RECIST)'), options: [
      opt('CR', 'Réponse complète', 'Complete response', 'استجابة كاملة'), opt('PR', 'Réponse partielle', 'Partial response', 'استجابة جزئية'),
      opt('SD', 'Maladie stable', 'Stable disease', 'مرض مستقر'), opt('PD', 'Progression', 'Progression', 'تطور المرض'), opt('NE', 'Non évaluable', 'Not evaluable', 'غير قابل للتقييم'),
    ] },
    { key: 'markerName', section: 'response', type: 'text', carry: true, maxLength: 40, label: L('Marqueur tumoral', 'Tumour marker', 'الواسم الورمي'), hint: L('ACE, CA 15-3, CA 125, PSA…', 'CEA, CA 15-3, CA 125, PSA…', 'CEA، CA 15-3…') },
    { key: 'markerValue', section: 'response', type: 'number', min: 0, max: 1e7, decimals: 1, label: L('Valeur du marqueur', 'Marker value', 'قيمة الواسم') },
    { key: 'decision', section: 'response', type: 'select', label: L('Décision', 'Decision', 'القرار'), options: [
      opt('CONTINUE', 'Poursuite du traitement', 'Continue treatment', 'مواصلة العلاج'), opt('CHANGE', 'Changement de ligne', 'Change treatment', 'تغيير العلاج'),
      opt('SURGERY', 'Chirurgie', 'Surgery', 'جراحة'), opt('SURVEILLANCE', 'Surveillance', 'Surveillance', 'مراقبة'), opt('SUPPORTIVE', 'Soins de support exclusifs', 'Supportive care only', 'رعاية داعمة فقط'),
    ] },
    ...conclusionFields(),
  ],
  flags: [
    { key: 'progression', level: 'danger', label: L('Progression : nouvelle RCP', 'Progression: back to the tumour board', 'تطور المرض: إعادة المناقشة'), when: (d) => d.response === 'PD' },
  ],
  charts: [{ field: 'markerValue' }],
  summary: ['response', 'markerValue', 'ecog', 'decision'],
};

export const ONCO_RECORD_TYPES: RecordTypeDef[] = [CHEMO_CYCLE, RADIOTHERAPY, ONCO_REVIEW];
