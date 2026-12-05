/**
 * Gynecology & obstetrics (modules PREGNANCY and GYNECOLOGY).
 *
 * Formulas (references to check against before production use):
 * - Due date: LMP + 280 days (Naegele). A dating ultrasound date (eddUs)
 *   replaces it when given.
 * - GA from CRL: Robinson & Fleming 1975, days = 8.052·√CRL(mm) + 23.73.
 * - Estimated fetal weight: Hadlock 1985 (HC, AC, FL in cm),
 *   log10(EFW) = 1.326 − 0.00326·AC·FL + 0.0107·HC + 0.0438·AC + 0.158·FL.
 * - Gestational diabetes, 75 g OGTT (IADPSG, g/L): fasting ≥ 0.92, 1 h ≥ 1.80, 2 h ≥ 1.53.
 * - Postnatal depression screening: EPDS ≥ 13.
 */
import { addDays, ageOn, daysBetween } from './engine';
import type { ComputeContext, EpisodeKindDef, L3, RecordTypeDef, SelectOption } from './types';

const L = (fr: string, en: string, ar: string): L3 => ({ fr, en, ar });
const opt = (value: string, fr: string, en: string, ar: string): SelectOption => ({ value, label: L(fr, en, ar) });

/** Effective LMP of the pregnancy: from the dating ultrasound when given. */
export function effectiveLmp(ep: Record<string, any> | null | undefined): string | null {
  if (!ep) return null;
  if (ep.eddUs) return addDays(ep.eddUs, -280);
  return ep.lmp ?? null;
}

/** Gestational age in days on a given day. */
export function gaDays(ep: Record<string, any> | null | undefined, day: string): number | null {
  const lmp = effectiveLmp(ep);
  if (!lmp) return null;
  const d = daysBetween(lmp, day);
  return d >= 0 && d <= 320 ? d : null;
}

export function weeksLabel(days: number): string {
  return `${Math.floor(days / 7)}+${days % 7}`;
}

export function hadlockEfw(hcMm?: number, acMm?: number, flMm?: number): number | null {
  if (!hcMm || !acMm || !flMm) return null;
  const hc = hcMm / 10, ac = acMm / 10, fl = flMm / 10;
  return Math.round(10 ** (1.326 - 0.00326 * ac * fl + 0.0107 * hc + 0.0438 * ac + 0.158 * fl));
}

export function robinsonGaDays(crlMm?: number): number | null {
  if (!crlMm || crlMm < 3 || crlMm > 90) return null;
  return Math.round(8.052 * Math.sqrt(crlMm) + 23.73);
}

const S = {
  exam: L('Examen', 'Examination', 'الفحص'),
  fetus: L('Fœtus', 'Fetus', 'الجنين'),
  urine: L('Bandelette urinaire', 'Urine dipstick', 'شريط البول'),
  notes: L('Conclusion', 'Conclusion', 'الخلاصة'),
  biometry: L('Biométrie', 'Biometry', 'القياسات الحيوية'),
  annexes: L('Annexes', 'Placenta and fluid', 'المشيمة والسائل'),
  serology: L('Sérologies', 'Serology', 'الفحوص المصلية'),
  glucose: L('HGPO 75 g', '75 g OGTT', 'اختبار تحمل الغلوكوز 75 غ'),
  baby: L('Nouveau-né', 'Newborn', 'المولود'),
  mother: L('Mère', 'Mother', 'الأم'),
  cycle: L('Cycle', 'Cycle', 'الدورة'),
  contraception: L('Contraception', 'Contraception', 'منع الحمل'),
};

const POS_NEG = [
  opt('NEG', 'Négatif', 'Negative', 'سلبي'),
  opt('POS', 'Positif', 'Positive', 'إيجابي'),
];
const IMMUNITY = [
  opt('IMMUNE', 'Immunisée', 'Immune', 'محصنة'),
  opt('NOT_IMMUNE', 'Non immunisée', 'Not immune', 'غير محصنة'),
  opt('SEROCONVERSION', 'Séroconversion', 'Seroconversion', 'تحول مصلي'),
];
const DIPSTICK = [
  opt('NEG', 'Négatif', 'Negative', 'سلبي'),
  opt('TRACE', 'Traces', 'Trace', 'آثار'),
  opt('1', '+', '+', '+'),
  opt('2', '++', '++', '++'),
  opt('3', '+++', '+++', '+++'),
];
const PRESENTATION = [
  opt('CEPHALIC', 'Céphalique', 'Cephalic', 'رأسي'),
  opt('BREECH', 'Siège', 'Breech', 'مقعدي'),
  opt('TRANSVERSE', 'Transverse', 'Transverse', 'عرضي'),
  opt('UNDETERMINED', 'Non déterminée', 'Undetermined', 'غير محدد'),
];
const MULTIPLE = [
  opt('SINGLE', 'Unique', 'Singleton', 'حمل وحيد'),
  opt('TWINS', 'Gémellaire', 'Twins', 'توأم'),
  opt('TRIPLETS', 'Triple ou plus', 'Triplets or more', 'ثلاثة أو أكثر'),
];

const gaComputed = {
  key: 'ga',
  label: L('Âge gestationnel', 'Gestational age', 'عمر الحمل'),
  unit: 'SA',
  format: 'weeks' as const,
  compute: (_d: Record<string, any>, ctx: ComputeContext) => gaDays(ctx.episode, ctx.recordedOn),
};

// ─── Episode: the pregnancy itself ─────────────────────────────────────────

export const PREGNANCY_EPISODE: EpisodeKindDef = {
  key: 'PREGNANCY',
  module: 'PREGNANCY',
  startField: 'lmp',
  label: L('Grossesse', 'Pregnancy', 'الحمل'),
  fields: [
    { key: 'lmp', type: 'date', required: true, label: L('Date des dernières règles (DDR)', 'Last menstrual period (LMP)', 'تاريخ آخر دورة شهرية') },
    { key: 'eddUs', type: 'date', label: L('Terme corrigé par l\'échographie de datation', 'Due date from dating scan', 'موعد الولادة حسب فحص التأريخ بالأشعة'), hint: L('Remplace le terme calculé depuis la DDR', 'Replaces the LMP due date', 'يحل محل الموعد المحسوب من آخر دورة') },
    { key: 'gravida', type: 'number', decimals: 0, min: 1, max: 25, label: L('Gestité (G)', 'Gravida (G)', 'عدد مرات الحمل') },
    { key: 'para', type: 'number', decimals: 0, min: 0, max: 25, label: L('Parité (P)', 'Para (P)', 'عدد الولادات') },
    { key: 'previousCesareans', type: 'number', decimals: 0, min: 0, max: 10, label: L('Césariennes antérieures', 'Previous C-sections', 'عمليات قيصرية سابقة') },
    { key: 'multiple', type: 'select', options: MULTIPLE, label: L('Grossesse', 'Number of fetuses', 'عدد الأجنة') },
    { key: 'bloodGroup', type: 'select', label: L('Groupe sanguin', 'Blood group', 'فصيلة الدم'), options: ['A', 'B', 'AB', 'O'].map((g) => opt(g, g, g, g)) },
    { key: 'rh', type: 'select', label: L('Rhésus', 'Rhesus', 'العامل الريزيسي'), options: [opt('POS', 'Positif', 'Positive', 'موجب'), opt('NEG', 'Négatif', 'Negative', 'سالب')] },
    { key: 'weightBefore', type: 'number', unit: 'kg', min: 30, max: 250, decimals: 1, label: L('Poids avant la grossesse', 'Pre-pregnancy weight', 'الوزن قبل الحمل') },
    { key: 'heightCm', type: 'number', unit: 'cm', min: 120, max: 210, decimals: 0, label: L('Taille', 'Height', 'الطول') },
    { key: 'riskFactors', type: 'multi', label: L('Facteurs de risque', 'Risk factors', 'عوامل الخطر'), options: [
      opt('HTA', 'HTA chronique', 'Chronic hypertension', 'ارتفاع ضغط مزمن'),
      opt('DIABETES', 'Diabète préexistant', 'Pre-existing diabetes', 'سكري سابق'),
      opt('PREV_GDM', 'Diabète gestationnel antérieur', 'Previous gestational diabetes', 'سكري حمل سابق'),
      opt('PREV_PREECLAMPSIA', 'Prééclampsie antérieure', 'Previous preeclampsia', 'تسمم حمل سابق'),
      opt('PREV_PRETERM', 'Accouchement prématuré antérieur', 'Previous preterm birth', 'ولادة مبكرة سابقة'),
      opt('PREV_LOSS', 'Fausses couches à répétition', 'Recurrent miscarriage', 'إجهاض متكرر'),
      opt('THYROID', 'Maladie thyroïdienne', 'Thyroid disease', 'مرض الغدة الدرقية'),
      opt('SMOKING', 'Tabac', 'Smoking', 'التدخين'),
    ] },
    { key: 'notes', type: 'text', multiline: true, maxLength: 1000, label: L('Remarques', 'Notes', 'ملاحظات') },
  ],
  computed: [
    { key: 'edd', format: 'text', label: L('Date prévue d\'accouchement', 'Due date', 'موعد الولادة المتوقع'),
      compute: (d) => d.eddUs || (d.lmp ? addDays(d.lmp, 280) : null) },
    { key: 'bmi', unit: 'kg/m²', label: L('IMC avant grossesse', 'Pre-pregnancy BMI', 'مؤشر كتلة الجسم قبل الحمل'),
      compute: (d) => (d.weightBefore && d.heightCm ? Math.round((d.weightBefore / (d.heightCm / 100) ** 2) * 10) / 10 : null) },
    { key: 'gaToday', format: 'weeks', unit: 'SA', label: L('Terme aujourd\'hui', 'Gestational age today', 'عمر الحمل اليوم'),
      compute: (d) => gaDays(d, new Date().toISOString().slice(0, 10)) },
  ],
  flags: [
    { key: 'rh_neg', level: 'warning', label: L('Rhésus négatif : prévention anti-D', 'Rh negative: anti-D prevention', 'ريزيس سالب: الوقاية بمضاد D'), when: (d) => d.rh === 'NEG' },
    { key: 'uterine_scar', level: 'warning', label: L('Utérus cicatriciel', 'Previous C-section', 'رحم به ندبة قيصرية'), when: (d) => (d.previousCesareans ?? 0) > 0 },
    { key: 'multiple', level: 'warning', label: L('Grossesse multiple', 'Multiple pregnancy', 'حمل متعدد'), when: (d) => d.multiple === 'TWINS' || d.multiple === 'TRIPLETS' },
    { key: 'obesity', level: 'info', label: L('IMC ≥ 30', 'BMI ≥ 30', 'مؤشر كتلة الجسم ≥ 30'), when: (d) => (d.bmi ?? 0) >= 30 },
    { key: 'age', level: 'info', label: L('Âge maternel ≥ 35 ans', 'Maternal age ≥ 35', 'عمر الأم ≥ 35 سنة'), when: (d, ctx) => (ageOn(ctx.patient.dateOfBirth, d.lmp ?? ctx.recordedOn) ?? 0) >= 35 },
    { key: 'risk', level: 'warning', label: L('Antécédents à risque', 'Risk factors present', 'سوابق خطر'), when: (d) => Array.isArray(d.riskFactors) && d.riskFactors.length > 0 },
  ],
  closeStatuses: [
    opt('DELIVERED', 'Accouchement', 'Delivered', 'ولادة'),
    opt('MISCARRIAGE', 'Fausse couche', 'Miscarriage', 'إجهاض تلقائي'),
    opt('ECTOPIC', 'Grossesse extra-utérine', 'Ectopic pregnancy', 'حمل خارج الرحم'),
    opt('TERMINATION', 'Interruption médicale', 'Medical termination', 'إنهاء طبي للحمل'),
    opt('OTHER', 'Autre', 'Other', 'أخرى'),
  ],
  banner: (d) => {
    const ga = gaDays(d, new Date().toISOString().slice(0, 10));
    const edd = d.eddUs || (d.lmp ? addDays(d.lmp, 280) : null);
    if (ga == null || !edd) return null;
    const w = weeksLabel(ga);
    const [y, m, dd] = String(edd).split('-');
    const local = `${dd}/${m}/${y}`;
    return L(`${w} SA · terme ${local}`, `${w} weeks · due ${edd}`, `${w} أسبوع · الموعد ${local}`);
  },
};

// ─── Records of the pregnancy ──────────────────────────────────────────────

const ANTENATAL_VISIT: RecordTypeDef = {
  key: 'ANTENATAL_VISIT',
  module: 'PREGNANCY',
  episodeKind: 'PREGNANCY',
  label: L('Consultation prénatale', 'Antenatal visit', 'فحص ما قبل الولادة'),
  sections: { exam: S.exam, fetus: S.fetus, urine: S.urine, notes: S.notes },
  fields: [
    { key: 'weightKg', section: 'exam', type: 'number', unit: 'kg', min: 30, max: 250, decimals: 1, label: L('Poids', 'Weight', 'الوزن') },
    { key: 'bpSys', section: 'exam', type: 'number', unit: 'mmHg', min: 60, max: 260, decimals: 0, label: L('TA systolique', 'Systolic BP', 'الضغط الانقباضي') },
    { key: 'bpDia', section: 'exam', type: 'number', unit: 'mmHg', min: 30, max: 160, decimals: 0, label: L('TA diastolique', 'Diastolic BP', 'الضغط الانبساطي') },
    { key: 'fundalHeight', section: 'exam', type: 'number', unit: 'cm', min: 5, max: 50, decimals: 0, label: L('Hauteur utérine', 'Fundal height', 'ارتفاع قاع الرحم') },
    { key: 'edema', section: 'exam', type: 'select', label: L('Œdèmes', 'Edema', 'الوذمة'), options: [
      opt('NONE', 'Absents', 'None', 'لا يوجد'), opt('1', '+', '+', '+'), opt('2', '++', '++', '++'), opt('3', '+++', '+++', '+++'),
    ] },
    { key: 'fhr', section: 'fetus', type: 'number', unit: 'bpm', min: 50, max: 240, decimals: 0, label: L('Bruits du cœur fœtal', 'Fetal heart rate', 'نبض قلب الجنين') },
    { key: 'movements', section: 'fetus', type: 'select', label: L('Mouvements actifs', 'Fetal movements', 'حركات الجنين'), options: [
      opt('PRESENT', 'Présents', 'Present', 'موجودة'), opt('REDUCED', 'Diminués', 'Reduced', 'قليلة'), opt('ABSENT', 'Absents', 'Absent', 'غائبة'), opt('NA', 'Pas encore perçus', 'Not felt yet', 'لم تُحس بعد'),
    ] },
    { key: 'presentation', section: 'fetus', type: 'select', options: PRESENTATION, label: L('Présentation', 'Presentation', 'المجيء') },
    { key: 'urineProtein', section: 'urine', type: 'select', options: DIPSTICK, label: L('Protéinurie', 'Protein', 'البروتين في البول') },
    { key: 'urineGlucose', section: 'urine', type: 'select', options: DIPSTICK, label: L('Glycosurie', 'Glucose', 'السكر في البول') },
    { key: 'complaints', section: 'notes', type: 'text', multiline: true, maxLength: 1000, label: L('Plaintes', 'Complaints', 'الشكاوى') },
    { key: 'plan', section: 'notes', type: 'text', multiline: true, maxLength: 1000, label: L('Conduite à tenir', 'Plan', 'الخطة') },
  ],
  computed: [
    gaComputed,
    { key: 'weightGain', unit: 'kg', label: L('Prise de poids', 'Weight gain', 'زيادة الوزن'),
      compute: (d, ctx) => (d.weightKg && ctx.episode?.weightBefore ? Math.round((d.weightKg - ctx.episode.weightBefore) * 10) / 10 : null) },
  ],
  flags: [
    { key: 'severe_hta', level: 'danger', label: L('HTA sévère (≥ 160/110)', 'Severe hypertension (≥ 160/110)', 'ارتفاع ضغط شديد (≥ 160/110)'), when: (d) => d.bpSys >= 160 || d.bpDia >= 110 },
    { key: 'hta', level: 'warning', label: L('HTA (≥ 140/90)', 'Hypertension (≥ 140/90)', 'ارتفاع الضغط (≥ 140/90)'), when: (d) => (d.bpSys >= 140 && d.bpSys < 160) || (d.bpDia >= 90 && d.bpDia < 110) },
    { key: 'preeclampsia', level: 'danger', label: L('HTA + protéinurie : suspicion de prééclampsie', 'Hypertension + proteinuria: suspected preeclampsia', 'ارتفاع ضغط + بروتين: اشتباه تسمم الحمل'),
      when: (d) => (d.bpSys >= 140 || d.bpDia >= 90) && ['1', '2', '3'].includes(d.urineProtein) },
    { key: 'fhr', level: 'danger', label: L('Rythme cardiaque fœtal anormal', 'Abnormal fetal heart rate', 'نبض قلب الجنين غير طبيعي'), when: (d) => d.fhr != null && (d.fhr < 110 || d.fhr > 160) },
    { key: 'movements', level: 'warning', label: L('Mouvements fœtaux diminués', 'Reduced fetal movements', 'نقص حركات الجنين'), when: (d) => d.movements === 'REDUCED' || d.movements === 'ABSENT' },
    { key: 'glycosuria', level: 'info', label: L('Glycosurie', 'Glycosuria', 'سكر في البول'), when: (d) => ['1', '2', '3'].includes(d.urineGlucose) },
  ],
  charts: [
    { field: 'weightKg', x: 'ga' },
    { field: 'fundalHeight', x: 'ga' },
    { field: 'bpSys', x: 'ga', normal: { max: 140 } },
    { field: 'bpDia', x: 'ga', normal: { max: 90 } },
  ],
  summary: ['weightKg', 'bpSys', 'bpDia', 'fundalHeight', 'fhr', 'presentation'],
  normal: { edema: 'NONE', movements: 'PRESENT', urineProtein: 'NEG', urineGlucose: 'NEG' },
};

const OBSTETRIC_US: RecordTypeDef = {
  key: 'OBSTETRIC_US',
  attachments: true,
  module: 'PREGNANCY',
  episodeKind: 'PREGNANCY',
  label: L('Échographie obstétricale', 'Obstetric ultrasound', 'فحص الحمل بالأشعة'),
  sections: { biometry: S.biometry, fetus: S.fetus, annexes: S.annexes, notes: S.notes },
  fields: [
    { key: 'trimester', type: 'select', required: true, label: L('Échographie', 'Scan', 'الفحص'), options: [
      opt('T1', '1er trimestre (datation)', '1st trimester (dating)', 'الثلث الأول (التأريخ)'),
      opt('T2', '2e trimestre (morphologie)', '2nd trimester (anomaly)', 'الثلث الثاني (المورفولوجيا)'),
      opt('T3', '3e trimestre (croissance)', '3rd trimester (growth)', 'الثلث الثالث (النمو)'),
      opt('OTHER', 'Autre', 'Other', 'أخرى'),
    ] },
    { key: 'fetuses', section: 'fetus', type: 'number', decimals: 0, min: 1, max: 5, label: L('Nombre de fœtus', 'Number of fetuses', 'عدد الأجنة') },
    { key: 'cardiacActivity', section: 'fetus', type: 'select', label: L('Activité cardiaque', 'Cardiac activity', 'النشاط القلبي'), options: [
      opt('PRESENT', 'Présente', 'Present', 'موجود'), opt('ABSENT', 'Absente', 'Absent', 'غائب'),
    ] },
    { key: 'crl', section: 'biometry', type: 'number', unit: 'mm', min: 2, max: 90, decimals: 1, label: L('LCC (longueur cranio-caudale)', 'CRL (crown–rump length)', 'الطول من الرأس إلى المقعدة'), showIf: { field: 'trimester', in: ['T1'] } },
    { key: 'nt', section: 'biometry', type: 'number', unit: 'mm', min: 0.5, max: 10, decimals: 1, label: L('Clarté nucale', 'Nuchal translucency', 'الشفافية القفوية'), showIf: { field: 'trimester', in: ['T1'] } },
    { key: 'bpd', section: 'biometry', type: 'number', unit: 'mm', min: 10, max: 110, decimals: 1, label: L('BIP', 'BPD', 'القطر بين الجداريين') },
    { key: 'hc', section: 'biometry', type: 'number', unit: 'mm', min: 50, max: 380, decimals: 1, label: L('Périmètre crânien', 'Head circumference', 'محيط الرأس') },
    { key: 'ac', section: 'biometry', type: 'number', unit: 'mm', min: 40, max: 420, decimals: 1, label: L('Périmètre abdominal', 'Abdominal circumference', 'محيط البطن') },
    { key: 'fl', section: 'biometry', type: 'number', unit: 'mm', min: 5, max: 90, decimals: 1, label: L('Longueur fémorale', 'Femur length', 'طول عظم الفخذ') },
    { key: 'presentation', section: 'fetus', type: 'select', options: PRESENTATION, label: L('Présentation', 'Presentation', 'المجيء'), showIf: { field: 'trimester', in: ['T2', 'T3', 'OTHER'] } },
    { key: 'sex', section: 'fetus', type: 'select', label: L('Sexe (si souhaité)', 'Sex (if wanted)', 'الجنس (إن رغبت)'), options: [
      opt('F', 'Fille', 'Girl', 'بنت'), opt('M', 'Garçon', 'Boy', 'ولد'), opt('UNKNOWN', 'Non vu / non dit', 'Not seen / not told', 'غير محدد'),
    ] },
    { key: 'placenta', section: 'annexes', type: 'select', label: L('Placenta', 'Placenta', 'المشيمة'), options: [
      opt('ANTERIOR', 'Antérieur', 'Anterior', 'أمامية'), opt('POSTERIOR', 'Postérieur', 'Posterior', 'خلفية'),
      opt('FUNDAL', 'Fundique', 'Fundal', 'قاعية'), opt('LOW', 'Bas inséré', 'Low-lying', 'منزاحة للأسفل'), opt('PREVIA', 'Prævia recouvrant', 'Placenta previa', 'مشيمة منزاحة تغطي عنق الرحم'),
    ] },
    { key: 'afi', section: 'annexes', type: 'number', unit: 'cm', min: 0, max: 50, decimals: 1, label: L('Index amniotique', 'Amniotic fluid index', 'مؤشر السائل الأمنيوسي') },
    { key: 'anomalies', section: 'notes', type: 'text', multiline: true, maxLength: 1000, label: L('Anomalies morphologiques', 'Structural findings', 'تشوهات خلقية') },
    { key: 'conclusion', section: 'notes', type: 'text', multiline: true, maxLength: 1000, label: L('Conclusion', 'Conclusion', 'الخلاصة') },
  ],
  computed: [
    gaComputed,
    { key: 'gaByCrl', format: 'weeks', unit: 'SA', section: 'biometry', label: L('Âge selon la LCC', 'GA by CRL', 'عمر الحمل حسب الطول'), compute: (d) => robinsonGaDays(d.crl) },
    { key: 'eddByCrl', format: 'text', section: 'biometry', label: L('Terme selon la LCC', 'Due date by CRL', 'موعد الولادة حسب الطول'),
      compute: (d, ctx) => { const g = robinsonGaDays(d.crl); return g == null ? null : addDays(ctx.recordedOn, 280 - g); } },
    { key: 'efw', unit: 'g', section: 'biometry', label: L('Poids fœtal estimé (Hadlock)', 'Estimated fetal weight (Hadlock)', 'الوزن التقديري للجنين'), compute: (d) => hadlockEfw(d.hc, d.ac, d.fl) },
  ],
  flags: [
    { key: 'no_heart', level: 'danger', label: L('Activité cardiaque absente', 'No cardiac activity', 'غياب النشاط القلبي'), when: (d) => d.cardiacActivity === 'ABSENT' },
    { key: 'nt', level: 'warning', label: L('Clarté nucale ≥ 3,5 mm', 'Nuchal translucency ≥ 3.5 mm', 'الشفافية القفوية ≥ 3.5 مم'), when: (d) => d.nt >= 3.5 },
    { key: 'oligo', level: 'warning', label: L('Oligoamnios (IA < 5 cm)', 'Oligohydramnios (AFI < 5 cm)', 'نقص السائل الأمنيوسي'), when: (d) => d.afi != null && d.afi < 5 },
    { key: 'hydramnios', level: 'warning', label: L('Hydramnios (IA > 25 cm)', 'Polyhydramnios (AFI > 25 cm)', 'زيادة السائل الأمنيوسي'), when: (d) => d.afi > 25 },
    { key: 'previa', level: 'danger', label: L('Placenta prævia', 'Placenta previa', 'مشيمة منزاحة'), when: (d) => d.placenta === 'PREVIA' },
    { key: 'breech_late', level: 'info', label: L('Siège au 3e trimestre', 'Breech in 3rd trimester', 'مجيء مقعدي في الثلث الثالث'), when: (d) => d.trimester === 'T3' && d.presentation === 'BREECH' },
  ],
  charts: [{ field: 'efw', x: 'ga' }, { field: 'afi', x: 'ga', normal: { min: 5, max: 25 } }],
  summary: ['trimester', 'crl', 'bpd', 'hc', 'ac', 'fl', 'afi'],
};

const PREGNANCY_LABS: RecordTypeDef = {
  key: 'PREGNANCY_LABS',
  module: 'PREGNANCY',
  episodeKind: 'PREGNANCY',
  label: L('Bilan de grossesse', 'Pregnancy tests', 'تحاليل الحمل'),
  sections: { serology: S.serology, glucose: S.glucose, notes: S.notes },
  fields: [
    { key: 'toxo', carry: true, section: 'serology', type: 'select', options: IMMUNITY, label: L('Toxoplasmose', 'Toxoplasmosis', 'داء المقوسات') },
    { key: 'rubella', carry: true, section: 'serology', type: 'select', options: IMMUNITY, label: L('Rubéole', 'Rubella', 'الحصبة الألمانية') },
    { key: 'hiv', section: 'serology', type: 'select', options: POS_NEG, label: L('VIH', 'HIV', 'فيروس نقص المناعة') },
    { key: 'hbs', section: 'serology', type: 'select', options: POS_NEG, label: L('Antigène HBs', 'HBs antigen', 'التهاب الكبد ب') },
    { key: 'hcv', section: 'serology', type: 'select', options: POS_NEG, label: L('Hépatite C', 'Hepatitis C', 'التهاب الكبد ج') },
    { key: 'syphilis', section: 'serology', type: 'select', options: POS_NEG, label: L('Syphilis (TPHA-VDRL)', 'Syphilis', 'الزهري') },
    { key: 'hb', section: 'serology', type: 'number', unit: 'g/dL', min: 3, max: 20, decimals: 1, label: L('Hémoglobine', 'Hemoglobin', 'الهيموغلوبين') },
    { key: 'ogttFasting', section: 'glucose', type: 'number', unit: 'g/L', min: 0.3, max: 5, decimals: 2, label: L('À jeun', 'Fasting', 'على الريق') },
    { key: 'ogtt1h', section: 'glucose', type: 'number', unit: 'g/L', min: 0.3, max: 6, decimals: 2, label: L('1 heure', '1 hour', 'بعد ساعة') },
    { key: 'ogtt2h', section: 'glucose', type: 'number', unit: 'g/L', min: 0.3, max: 6, decimals: 2, label: L('2 heures', '2 hours', 'بعد ساعتين') },
    { key: 'notes', section: 'notes', type: 'text', multiline: true, maxLength: 1000, label: L('Autres résultats', 'Other results', 'نتائج أخرى') },
  ],
  computed: [gaComputed],
  flags: [
    { key: 'gdm', level: 'warning', label: L('Diabète gestationnel (critères IADPSG)', 'Gestational diabetes (IADPSG)', 'سكري الحمل'),
      when: (d) => d.ogttFasting >= 0.92 || d.ogtt1h >= 1.8 || d.ogtt2h >= 1.53 },
    { key: 'toxo_neg', level: 'info', label: L('Toxoplasmose non immunisée : surveillance mensuelle', 'Not immune to toxoplasmosis: monthly checks', 'غير محصنة ضد داء المقوسات: مراقبة شهرية'), when: (d) => d.toxo === 'NOT_IMMUNE' },
    { key: 'seroconv', level: 'danger', label: L('Séroconversion', 'Seroconversion', 'تحول مصلي'), when: (d) => d.toxo === 'SEROCONVERSION' || d.rubella === 'SEROCONVERSION' },
    { key: 'infection', level: 'danger', label: L('Sérologie positive', 'Positive serology', 'فحص مصلي إيجابي'), when: (d) => [d.hiv, d.hbs, d.hcv, d.syphilis].includes('POS') },
    { key: 'anemia', level: 'warning', label: L('Anémie (Hb < 11 g/dL)', 'Anemia (Hb < 11 g/dL)', 'فقر الدم'), when: (d) => d.hb != null && d.hb < 11 },
  ],
  summary: ['toxo', 'rubella', 'hb', 'ogttFasting', 'ogtt1h', 'ogtt2h'],
};

const DELIVERY: RecordTypeDef = {
  key: 'DELIVERY',
  module: 'PREGNANCY',
  episodeKind: 'PREGNANCY',
  closesEpisode: 'DELIVERED',
  label: L('Accouchement', 'Delivery', 'الولادة'),
  sections: { mother: S.mother, baby: S.baby, notes: S.notes },
  fields: [
    { key: 'mode', section: 'mother', type: 'select', required: true, label: L('Mode d\'accouchement', 'Mode of delivery', 'طريقة الولادة'), options: [
      opt('VAGINAL', 'Voie basse', 'Vaginal', 'ولادة طبيعية'), opt('ASSISTED', 'Voie basse instrumentale', 'Assisted vaginal', 'ولادة طبيعية بمساعدة الأدوات'),
      opt('CESAREAN_PLANNED', 'Césarienne programmée', 'Planned C-section', 'قيصرية مبرمجة'), opt('CESAREAN_EMERGENCY', 'Césarienne en urgence', 'Emergency C-section', 'قيصرية مستعجلة'),
    ] },
    { key: 'bloodLoss', section: 'mother', type: 'number', unit: 'mL', min: 0, max: 5000, decimals: 0, label: L('Pertes sanguines', 'Blood loss', 'كمية النزيف') },
    { key: 'babySex', section: 'baby', type: 'select', label: L('Sexe', 'Sex', 'الجنس'), options: [opt('F', 'Fille', 'Girl', 'بنت'), opt('M', 'Garçon', 'Boy', 'ولد')] },
    { key: 'birthWeight', section: 'baby', type: 'number', unit: 'g', min: 300, max: 7000, decimals: 0, label: L('Poids de naissance', 'Birth weight', 'وزن الولادة') },
    { key: 'birthLength', section: 'baby', type: 'number', unit: 'cm', min: 25, max: 65, decimals: 1, label: L('Taille', 'Length', 'الطول') },
    { key: 'headCirc', section: 'baby', type: 'number', unit: 'cm', min: 20, max: 45, decimals: 1, label: L('Périmètre crânien', 'Head circumference', 'محيط الرأس') },
    { key: 'apgar1', section: 'baby', type: 'number', decimals: 0, min: 0, max: 10, label: L('Apgar à 1 min', 'Apgar at 1 min', 'أبغار في الدقيقة 1') },
    { key: 'apgar5', section: 'baby', type: 'number', decimals: 0, min: 0, max: 10, label: L('Apgar à 5 min', 'Apgar at 5 min', 'أبغار في الدقيقة 5') },
    { key: 'complications', section: 'notes', type: 'text', multiline: true, maxLength: 1000, label: L('Complications', 'Complications', 'المضاعفات') },
  ],
  computed: [gaComputed],
  flags: [
    { key: 'preterm', level: 'warning', label: L('Prématurité (< 37 SA)', 'Preterm (< 37 weeks)', 'ولادة مبكرة'), when: (d) => d.ga != null && d.ga < 37 * 7 },
    { key: 'pph', level: 'danger', label: L('Hémorragie du post-partum (≥ 500 mL)', 'Postpartum hemorrhage (≥ 500 mL)', 'نزيف ما بعد الولادة'), when: (d) => d.bloodLoss >= 500 },
    { key: 'apgar', level: 'warning', label: L('Apgar à 5 min < 7', 'Apgar at 5 min < 7', 'أبغار أقل من 7'), when: (d) => d.apgar5 != null && d.apgar5 < 7 },
    { key: 'lbw', level: 'warning', label: L('Petit poids de naissance (< 2500 g)', 'Low birth weight (< 2500 g)', 'وزن منخفض عند الولادة'), when: (d) => d.birthWeight != null && d.birthWeight < 2500 },
  ],
  summary: ['mode', 'babySex', 'birthWeight', 'apgar5'],
};

const POSTNATAL_VISIT: RecordTypeDef = {
  key: 'POSTNATAL_VISIT',
  module: 'PREGNANCY',
  episodeKind: 'PREGNANCY',
  label: L('Visite post-natale', 'Postnatal visit', 'فحص ما بعد الولادة'),
  fields: [
    { key: 'bpSys', type: 'number', unit: 'mmHg', min: 60, max: 260, decimals: 0, label: L('TA systolique', 'Systolic BP', 'الضغط الانقباضي') },
    { key: 'bpDia', type: 'number', unit: 'mmHg', min: 30, max: 160, decimals: 0, label: L('TA diastolique', 'Diastolic BP', 'الضغط الانبساطي') },
    { key: 'bleeding', type: 'select', label: L('Lochies / saignements', 'Bleeding', 'النزيف'), options: [
      opt('NORMAL', 'Normaux', 'Normal', 'عادي'), opt('HEAVY', 'Abondants', 'Heavy', 'غزير'), opt('FOUL', 'Malodorants', 'Foul-smelling', 'كريه الرائحة'),
    ] },
    { key: 'scar', type: 'select', label: L('Cicatrice / périnée', 'Scar / perineum', 'الجرح / العجان'), options: [
      opt('OK', 'Bonne cicatrisation', 'Healing well', 'التئام جيد'), opt('INFECTED', 'Signes d\'infection', 'Signs of infection', 'علامات التهاب'), opt('NA', 'Sans objet', 'Not applicable', 'لا ينطبق'),
    ] },
    { key: 'breastfeeding', type: 'select', label: L('Allaitement', 'Feeding', 'الرضاعة'), options: [
      opt('EXCLUSIVE', 'Maternel exclusif', 'Exclusive breastfeeding', 'رضاعة طبيعية حصرية'), opt('MIXED', 'Mixte', 'Mixed', 'مختلطة'), opt('FORMULA', 'Artificiel', 'Formula', 'اصطناعية'),
    ] },
    { key: 'epds', type: 'number', decimals: 0, min: 0, max: 30, label: L('Score EPDS', 'EPDS score', 'مقياس إدنبرة للاكتئاب'), hint: L('Échelle d\'Édimbourg (dépression post-natale)', 'Edinburgh postnatal depression scale', 'مقياس اكتئاب ما بعد الولادة') },
    { key: 'contraception', type: 'text', maxLength: 200, label: L('Contraception proposée', 'Contraception', 'وسيلة منع الحمل') },
    { key: 'notes', type: 'text', multiline: true, maxLength: 1000, label: L('Remarques', 'Notes', 'ملاحظات') },
  ],
  flags: [
    { key: 'epds', level: 'warning', label: L('EPDS ≥ 13 : dépression post-natale probable', 'EPDS ≥ 13: likely postnatal depression', 'احتمال اكتئاب ما بعد الولادة'), when: (d) => d.epds >= 13 },
    { key: 'hta', level: 'warning', label: L('HTA du post-partum', 'Postpartum hypertension', 'ارتفاع الضغط بعد الولادة'), when: (d) => d.bpSys >= 140 || d.bpDia >= 90 },
    { key: 'infection', level: 'warning', label: L('Signes d\'infection', 'Signs of infection', 'علامات التهاب'), when: (d) => d.bleeding === 'FOUL' || d.scar === 'INFECTED' },
  ],
  summary: ['bpSys', 'bpDia', 'bleeding', 'breastfeeding', 'epds'],
  normal: { scar: 'OK' },
};

// ─── Gynecology (outside pregnancy) ────────────────────────────────────────

const CONTRACEPTION = [
  opt('NONE', 'Aucune', 'None', 'لا شيء'),
  opt('PILL', 'Pilule', 'Pill', 'حبوب'),
  opt('IUD_COPPER', 'DIU cuivre', 'Copper IUD', 'لولب نحاسي'),
  opt('IUD_HORMONAL', 'DIU hormonal', 'Hormonal IUD', 'لولب هرموني'),
  opt('IMPLANT', 'Implant', 'Implant', 'غرسة'),
  opt('INJECTION', 'Injectable', 'Injection', 'حقن'),
  opt('CONDOM', 'Préservatif', 'Condom', 'واقي ذكري'),
  opt('OTHER', 'Autre', 'Other', 'أخرى'),
];

const GYN_CONSULT: RecordTypeDef = {
  key: 'GYN_CONSULT',
  module: 'GYNECOLOGY',
  label: L('Consultation gynécologique', 'Gynecological visit', 'فحص نسائي'),
  sections: { cycle: S.cycle, contraception: S.contraception, exam: S.exam },
  fields: [
    { key: 'lmp', section: 'cycle', type: 'date', label: L('Dernières règles', 'Last period', 'آخر دورة') },
    { key: 'cycleLength', carry: true, section: 'cycle', type: 'number', unit: 'j', decimals: 0, min: 10, max: 120, label: L('Durée du cycle', 'Cycle length', 'مدة الدورة') },
    { key: 'cycleRegular', carry: true, section: 'cycle', type: 'select', label: L('Cycles', 'Cycles', 'الدورات'), options: [
      opt('REGULAR', 'Réguliers', 'Regular', 'منتظمة'), opt('IRREGULAR', 'Irréguliers', 'Irregular', 'غير منتظمة'), opt('AMENORRHEA', 'Aménorrhée', 'No periods', 'انقطاع الطمث'), opt('MENOPAUSE', 'Ménopause', 'Menopause', 'سن اليأس'),
    ] },
    { key: 'dysmenorrhea', section: 'cycle', type: 'boolean', label: L('Règles douloureuses', 'Painful periods', 'دورة مؤلمة') },
    { key: 'contraception', carry: true, section: 'contraception', type: 'select', options: CONTRACEPTION, label: L('Méthode', 'Method', 'الوسيلة') },
    { key: 'contraceptionSince', carry: true, section: 'contraception', type: 'date', label: L('Depuis', 'Since', 'منذ') },
    { key: 'breastExam', section: 'exam', type: 'select', label: L('Examen des seins', 'Breast exam', 'فحص الثدي'), options: [
      opt('NORMAL', 'Normal', 'Normal', 'طبيعي'), opt('ABNORMAL', 'Anomalie', 'Abnormal', 'غير طبيعي'), opt('NOT_DONE', 'Non fait', 'Not done', 'لم يُجر'),
    ] },
    { key: 'speculum', section: 'exam', type: 'text', multiline: true, maxLength: 800, label: L('Spéculum', 'Speculum', 'فحص بالمنظار') },
    { key: 'pelvicExam', section: 'exam', type: 'text', multiline: true, maxLength: 800, label: L('Toucher vaginal', 'Pelvic exam', 'الفحص المهبلي') },
    { key: 'conclusion', section: 'exam', type: 'text', multiline: true, maxLength: 1000, label: L('Conclusion', 'Conclusion', 'الخلاصة') },
  ],
  computed: [
    { key: 'contraceptionYears', unit: 'ans', label: L('Ancienneté de la contraception', 'Years on method', 'مدة استعمال الوسيلة'),
      compute: (d, ctx) => (d.contraceptionSince ? Math.round((daysBetween(d.contraceptionSince, ctx.recordedOn) / 365.25) * 10) / 10 : null) },
  ],
  flags: [
    { key: 'breast', level: 'warning', label: L('Anomalie à l\'examen des seins', 'Abnormal breast exam', 'شذوذ في فحص الثدي'), when: (d) => d.breastExam === 'ABNORMAL' },
    { key: 'iud_old', level: 'info', label: L('DIU en place depuis plus de 5 ans', 'IUD in place for over 5 years', 'لولب منذ أكثر من 5 سنوات'),
      when: (d) => (d.contraception === 'IUD_COPPER' || d.contraception === 'IUD_HORMONAL') && (d.contraceptionYears ?? 0) >= 5 },
  ],
  summary: ['lmp', 'cycleRegular', 'contraception', 'breastExam'],
  normal: {
    speculum: L("Col d'aspect normal, pas de leucorrhées pathologiques.", 'Normal-looking cervix, no abnormal discharge.', 'عنق رحم طبيعي المظهر، لا إفرازات مرضية.'),
    pelvicExam: L('Utérus de taille normale, mobile, indolore. Annexes libres.', 'Normal-sized, mobile, non-tender uterus. Adnexa free.', 'رحم طبيعي الحجم، متحرك وغير مؤلم. الملحقات حرة.'),
  },
};

const CERVICAL_SCREENING: RecordTypeDef = {
  key: 'CERVICAL_SCREENING',
  module: 'GYNECOLOGY',
  label: L('Dépistage du col (frottis / HPV)', 'Cervical screening (Pap / HPV)', 'الكشف عن سرطان عنق الرحم'),
  fields: [
    { key: 'test', type: 'select', required: true, label: L('Test', 'Test', 'الفحص'), options: [
      opt('PAP', 'Frottis cervico-utérin', 'Pap smear', 'مسحة عنق الرحم'), opt('HPV', 'Test HPV', 'HPV test', 'فحص فيروس الورم الحليمي'), opt('COTEST', 'Frottis + HPV', 'Pap + HPV', 'مسحة + فحص الفيروس'),
    ] },
    { key: 'result', type: 'select', required: true, label: L('Résultat', 'Result', 'النتيجة'), options: [
      opt('NILM', 'Normal (NILM)', 'Normal (NILM)', 'طبيعي'), opt('ASCUS', 'ASC-US', 'ASC-US', 'ASC-US'), opt('LSIL', 'LSIL (bas grade)', 'LSIL (low grade)', 'آفة منخفضة الدرجة'),
      opt('HSIL', 'HSIL (haut grade)', 'HSIL (high grade)', 'آفة عالية الدرجة'), opt('AGC', 'AGC', 'AGC', 'AGC'), opt('CARCINOMA', 'Carcinome', 'Carcinoma', 'سرطان'),
      opt('HPV_NEG', 'HPV négatif', 'HPV negative', 'الفيروس سلبي'), opt('HPV_POS', 'HPV positif', 'HPV positive', 'الفيروس إيجابي'),
    ] },
    { key: 'lab', type: 'text', maxLength: 200, label: L('Laboratoire', 'Laboratory', 'المخبر') },
    { key: 'followUp', type: 'text', multiline: true, maxLength: 800, label: L('Conduite à tenir', 'Follow-up', 'المتابعة') },
  ],
  computed: [
    { key: 'nextDue', format: 'text', label: L('Prochain dépistage', 'Next screening', 'الكشف القادم'),
      compute: (d, ctx) => (d.result === 'NILM' ? addDays(ctx.recordedOn, 3 * 365) : d.result === 'HPV_NEG' ? addDays(ctx.recordedOn, 5 * 365) : null) },
  ],
  flags: [
    { key: 'abnormal', level: 'warning', label: L('Résultat anormal : colposcopie à discuter', 'Abnormal result: consider colposcopy', 'نتيجة غير طبيعية: يُقترح التنظير'),
      when: (d) => ['ASCUS', 'LSIL', 'AGC', 'HPV_POS'].includes(d.result) },
    { key: 'high', level: 'danger', label: L('Lésion de haut grade', 'High-grade lesion', 'آفة عالية الدرجة'), when: (d) => d.result === 'HSIL' || d.result === 'CARCINOMA' },
  ],
  summary: ['test', 'result'],
};

const GYN_US: RecordTypeDef = {
  key: 'GYN_US',
  attachments: true,
  module: 'GYNECOLOGY',
  label: L('Échographie pelvienne', 'Pelvic ultrasound', 'فحص الحوض بالأشعة'),
  fields: [
    { key: 'uterusLength', type: 'number', unit: 'mm', min: 20, max: 200, decimals: 0, label: L('Utérus (longueur)', 'Uterus (length)', 'طول الرحم') },
    { key: 'endometrium', type: 'number', unit: 'mm', min: 0, max: 40, decimals: 1, label: L('Endomètre', 'Endometrium', 'بطانة الرحم') },
    { key: 'fibroids', type: 'text', maxLength: 500, label: L('Fibromes', 'Fibroids', 'الأورام الليفية') },
    { key: 'ovaries', type: 'bilateral', of: { type: 'text', maxLength: 300 }, label: L('Ovaires', 'Ovaries', 'المبيضان'),
      sides: { right: L('Ovaire droit', 'Right ovary', 'المبيض الأيمن'), left: L('Ovaire gauche', 'Left ovary', 'المبيض الأيسر') } },
    { key: 'follicles', type: 'bilateral', of: { type: 'number', decimals: 0, min: 0, max: 60 }, label: L('Nombre de follicules', 'Follicle count', 'عدد الجريبات'),
      sides: { right: L('Droit', 'Right', 'الأيمن'), left: L('Gauche', 'Left', 'الأيسر') } },
    { key: 'conclusion', type: 'text', multiline: true, maxLength: 1000, label: L('Conclusion', 'Conclusion', 'الخلاصة') },
  ],
  flags: [
    { key: 'pcos', level: 'info', label: L('≥ 20 follicules sur un ovaire', '≥ 20 follicles on one ovary', '20 جريبا أو أكثر في مبيض'),
      when: (d) => (d.follicles?.right ?? 0) >= 20 || (d.follicles?.left ?? 0) >= 20 },
  ],
  summary: ['uterusLength', 'endometrium', 'fibroids'],
};

export const GYNECOLOGY_RECORD_TYPES: RecordTypeDef[] = [
  ANTENATAL_VISIT,
  OBSTETRIC_US,
  PREGNANCY_LABS,
  DELIVERY,
  POSTNATAL_VISIT,
  GYN_CONSULT,
  CERVICAL_SCREENING,
  GYN_US,
];
