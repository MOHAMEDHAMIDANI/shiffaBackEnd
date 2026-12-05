/**
 * Lungs (module LUNG): spirometry (printable), asthma control (ACT), COPD
 * assessment (CAT, mMRC, GOLD group), sleep study and oxygen therapy.
 *
 * References (check before relying on them):
 * - Obstruction: post-bronchodilator FEV1/FVC < 0.70 (GOLD fixed ratio).
 *   GOLD grade by post-bronchodilator FEV1 % predicted: ≥ 80 GOLD 1, 50–79
 *   GOLD 2, 30–49 GOLD 3, < 30 GOLD 4.
 * - Significant bronchodilator response: FEV1 + ≥ 12 % and + ≥ 200 mL.
 * - ACT (5 items, 1–5 each, total 5–25): ≥ 20 well controlled, 16–19 not well
 *   controlled, ≤ 15 very poorly controlled.
 * - CAT (8 items, 0–5 each, total 0–40): < 10 low impact, 10–20 medium,
 *   21–30 high, > 30 very high. GOLD 2023 groups: E = ≥ 2 moderate
 *   exacerbations or ≥ 1 hospitalisation in the year; otherwise A = mMRC 0–1
 *   and CAT < 10, B = mMRC ≥ 2 or CAT ≥ 10.
 * - Sleep apnoea (AHI per hour): < 5 normal, 5–14 mild, 15–29 moderate, ≥ 30
 *   severe. Epworth > 10 = excessive daytime sleepiness. CPAP adherence ≥ 4 h
 *   per night.
 * - Long-term oxygen: PaO2 ≤ 55 mmHg at rest (or ≤ 60 with cor pulmonale or
 *   polycythaemia), at least 15 h a day.
 */
import { L, opt, conclusionFields, isNum, round, scaleItem, itemsTotal } from './helpers';
import type { L3, RecordTypeDef, SelectOption } from './types';

const S = {
  pre: L('Avant bronchodilatateur', 'Before bronchodilator', 'قبل موسع القصبات'),
  post: L('Après bronchodilatateur', 'After bronchodilator', 'بعد موسع القصبات'),
  result: L('Interprétation', 'Interpretation', 'التفسير'),
  act: L('Test de contrôle de l\'asthme (4 dernières semaines)', 'Asthma control test (last 4 weeks)', 'اختبار السيطرة على الربو (آخر 4 أسابيع)'),
  cat: L('Retentissement (CAT)', 'Impact (CAT)', 'التأثير (CAT)'),
  history: L('Exacerbations (12 derniers mois)', 'Flare-ups (last 12 months)', 'النوبات (آخر 12 شهرًا)'),
  treatment: L('Traitement', 'Treatment', 'العلاج'),
  study: L('Enregistrement', 'Recording', 'التسجيل'),
  cpap: L('Pression positive continue (PPC)', 'CPAP', 'جهاز الضغط الهوائي الإيجابي'),
  gas: L('Gaz du sang et saturation', 'Blood gases and saturation', 'غازات الدم والتشبع'),
  oxygen: L('Oxygénothérapie', 'Oxygen therapy', 'العلاج بالأكسجين'),
  notes: L('Conclusion', 'Conclusion', 'الخلاصة'),
};

// ─── Spirometry ───────────────────────────────────────────────────────────

const LITRES = { type: 'number' as const, unit: 'L', min: 0.1, max: 9, decimals: 2 };
const PCT_PRED = { type: 'number' as const, unit: '%', min: 5, max: 200, decimals: 0 };

/** FEV1/FVC in percent. */
export const fevRatio = (fev1: unknown, fvc: unknown) => (isNum(fev1) && isNum(fvc) && fvc > 0 ? round((fev1 / fvc) * 100, 0) : null);

export function goldGrade(fev1PctPred: number | null): string | null {
  if (!isNum(fev1PctPred)) return null;
  if (fev1PctPred >= 80) return 'GOLD1';
  if (fev1PctPred >= 50) return 'GOLD2';
  if (fev1PctPred >= 30) return 'GOLD3';
  return 'GOLD4';
}

const SPIROMETRY: RecordTypeDef = {
  key: 'SPIROMETRY',
  module: 'LUNG',
  printable: true,
  attachments: true,
  label: L('Spirométrie', 'Spirometry', 'قياس التنفس'),
  sections: { pre: S.pre, post: S.post, result: S.result, notes: S.notes },
  fields: [
    { key: 'fev1', section: 'pre', ...LITRES, required: true, label: L('VEMS', 'FEV1', 'FEV1') },
    { key: 'fev1Pct', section: 'pre', ...PCT_PRED, label: L('VEMS (% de la théorique)', 'FEV1 (% predicted)', 'FEV1 (% من المتوقع)') },
    { key: 'fvc', section: 'pre', ...LITRES, required: true, label: L('CVF', 'FVC', 'FVC') },
    { key: 'fvcPct', section: 'pre', ...PCT_PRED, label: L('CVF (% de la théorique)', 'FVC (% predicted)', 'FVC (% من المتوقع)') },
    { key: 'pef', section: 'pre', type: 'number', unit: 'L/min', min: 30, max: 900, decimals: 0, label: L('Débit expiratoire de pointe', 'Peak flow', 'ذروة الجريان') },
    { key: 'bronchodilator', section: 'post', type: 'text', maxLength: 80, label: L('Bronchodilatateur', 'Bronchodilator', 'موسع القصبات'), hint: L('Salbutamol 400 µg', 'Salbutamol 400 µg', 'سالبوتامول 400 ميكروغرام') },
    { key: 'fev1Post', section: 'post', ...LITRES, label: L('VEMS', 'FEV1', 'FEV1') },
    { key: 'fev1PostPct', section: 'post', ...PCT_PRED, label: L('VEMS (% de la théorique)', 'FEV1 (% predicted)', 'FEV1 (% من المتوقع)') },
    { key: 'fvcPost', section: 'post', ...LITRES, label: L('CVF', 'FVC', 'FVC') },
    { key: 'quality', section: 'result', type: 'select', label: L('Qualité de l\'examen', 'Test quality', 'جودة الفحص'), options: [
      opt('GOOD', 'Bonne (critères ATS/ERS)', 'Good (ATS/ERS criteria)', 'جيدة'),
      opt('ACCEPTABLE', 'Acceptable', 'Acceptable', 'مقبولة'),
      opt('POOR', 'Médiocre : à interpréter avec prudence', 'Poor: interpret with care', 'ضعيفة: تفسير بحذر'),
    ] },
    ...conclusionFields(),
  ],
  computed: [
    { key: 'ratio', section: 'pre', unit: '%', label: L('VEMS/CVF', 'FEV1/FVC', 'FEV1/FVC'), compute: (d) => fevRatio(d.fev1, d.fvc) },
    { key: 'ratioPost', section: 'post', unit: '%', label: L('VEMS/CVF', 'FEV1/FVC', 'FEV1/FVC'), compute: (d) => fevRatio(d.fev1Post, d.fvcPost) },
    { key: 'reversibilityMl', section: 'post', unit: 'mL', signed: true, decimals: 0, label: L('Gain de VEMS', 'FEV1 change', 'تغير FEV1'),
      compute: (d) => (isNum(d.fev1) && isNum(d.fev1Post) ? round((d.fev1Post - d.fev1) * 1000, 0) : null) },
    { key: 'reversibilityPct', section: 'post', unit: '%', signed: true, decimals: 0, label: L('Gain de VEMS (%)', 'FEV1 change (%)', 'تغير FEV1 (%)'),
      compute: (d) => (isNum(d.fev1) && isNum(d.fev1Post) && d.fev1 > 0 ? round(((d.fev1Post - d.fev1) / d.fev1) * 100, 0) : null) },
    { key: 'pattern', section: 'result', format: 'text', label: L('Profil', 'Pattern', 'النمط'), options: [
      opt('NORMAL', 'Spirométrie normale', 'Normal spirometry', 'قياس طبيعي'),
      opt('OBSTRUCTIVE', 'Trouble ventilatoire obstructif', 'Obstruction', 'انسداد'),
      opt('RESTRICTIVE', 'Restriction suspectée (à confirmer par pléthysmographie)', 'Possible restriction (confirm with lung volumes)', 'احتمال تقييد (يؤكد بقياس الأحجام)'),
      opt('MIXED', 'Trouble mixte suspecté', 'Possible mixed pattern', 'احتمال نمط مختلط'),
    ], compute: (d) => {
      const ratio = isNum(d.ratioPost) ? d.ratioPost : d.ratio;
      if (!isNum(ratio)) return null;
      const lowFvc = isNum(d.fvcPct) && d.fvcPct < 80;
      if (ratio < 70) return lowFvc ? 'MIXED' : 'OBSTRUCTIVE';
      return lowFvc ? 'RESTRICTIVE' : 'NORMAL';
    } },
    { key: 'gold', section: 'result', format: 'text', label: L('Sévérité de l\'obstruction (GOLD)', 'Obstruction severity (GOLD)', 'شدة الانسداد (GOLD)'), options: [
      opt('GOLD1', 'GOLD 1 : légère', 'GOLD 1: mild', 'GOLD 1: خفيف'),
      opt('GOLD2', 'GOLD 2 : modérée', 'GOLD 2: moderate', 'GOLD 2: متوسط'),
      opt('GOLD3', 'GOLD 3 : sévère', 'GOLD 3: severe', 'GOLD 3: شديد'),
      opt('GOLD4', 'GOLD 4 : très sévère', 'GOLD 4: very severe', 'GOLD 4: شديد جدًا'),
    ], compute: (d) => (d.pattern === 'OBSTRUCTIVE' || d.pattern === 'MIXED' ? goldGrade(isNum(d.fev1PostPct) ? d.fev1PostPct : d.fev1Pct) : null) },
  ],
  flags: [
    { key: 'reversible', level: 'info', label: L('Réversibilité significative (≥ 12 % et ≥ 200 mL) : en faveur d\'un asthme', 'Significant bronchodilator response (≥ 12 % and ≥ 200 mL): suggests asthma', 'استجابة واضحة لموسع القصبات: ترجح الربو'),
      when: (d) => isNum(d.reversibilityPct) && isNum(d.reversibilityMl) && d.reversibilityPct >= 12 && d.reversibilityMl >= 200 },
    { key: 'obstruction', level: 'warning', label: L('Trouble ventilatoire obstructif', 'Airflow obstruction', 'انسداد في مجرى الهواء'), when: (d) => d.pattern === 'OBSTRUCTIVE' || d.pattern === 'MIXED' },
    { key: 'severe', level: 'danger', label: L('Obstruction sévère (GOLD 3-4)', 'Severe obstruction (GOLD 3-4)', 'انسداد شديد (GOLD 3-4)'), when: (d) => d.gold === 'GOLD3' || d.gold === 'GOLD4' },
    { key: 'noPost', level: 'info', label: L('Pas de mesure après bronchodilatateur : le diagnostic d\'obstruction repose sur le rapport post-BD', 'No post-bronchodilator values: obstruction is diagnosed on the post value', 'لا قياس بعد موسع القصبات'),
      when: (d) => isNum(d.ratio) && d.ratio < 70 && !isNum(d.ratioPost) },
  ],
  charts: [{ field: 'fev1' }, { field: 'fev1Pct', normal: { min: 80 } }, { field: 'ratio', normal: { min: 70 } }],
  summary: ['fev1', 'fev1Pct', 'ratio', 'pattern', 'gold'],
};

// ─── Asthma control ───────────────────────────────────────────────────────

const freq = (a: [string, string, string][]): SelectOption[] => a.map(([fr, en, ar], i) => opt(String(i + 1), fr, en, ar));

const ACT_ITEMS = [
  scaleItem('act1', 'act', L('L\'asthme a gêné les activités (travail, école, maison)', 'Asthma kept you from getting things done (work, school, home)', 'أعاق الربو أنشطتك (العمل، الدراسة، البيت)'), freq([
    ['Tout le temps', 'All of the time', 'طوال الوقت'], ['La plupart du temps', 'Most of the time', 'معظم الوقت'], ['Quelquefois', 'Some of the time', 'أحيانًا'], ['Rarement', 'A little of the time', 'نادرًا'], ['Jamais', 'None of the time', 'أبدًا'],
  ])),
  scaleItem('act2', 'act', L('Essoufflement', 'Shortness of breath', 'ضيق التنفس'), freq([
    ['Plus d\'une fois par jour', 'More than once a day', 'أكثر من مرة يوميًا'], ['Une fois par jour', 'Once a day', 'مرة يوميًا'], ['3 à 6 fois par semaine', '3 to 6 times a week', '3 إلى 6 مرات أسبوعيًا'], ['1 ou 2 fois par semaine', 'Once or twice a week', 'مرة أو مرتين أسبوعيًا'], ['Jamais', 'Not at all', 'أبدًا'],
  ])),
  scaleItem('act3', 'act', L('Réveils la nuit ou plus tôt que d\'habitude', 'Woken at night or earlier than usual', 'الاستيقاظ ليلًا أو أبكر من المعتاد'), freq([
    ['4 nuits ou plus par semaine', '4 or more nights a week', '4 ليالٍ أو أكثر أسبوعيًا'], ['2 à 3 nuits par semaine', '2 to 3 nights a week', '2 إلى 3 ليالٍ أسبوعيًا'], ['Une fois par semaine', 'Once a week', 'مرة أسبوعيًا'], ['1 ou 2 fois en tout', 'Once or twice', 'مرة أو مرتين'], ['Jamais', 'Not at all', 'أبدًا'],
  ])),
  scaleItem('act4', 'act', L('Utilisation du traitement de secours', 'Use of the reliever inhaler', 'استعمال بخاخ الإسعاف'), freq([
    ['3 fois par jour ou plus', '3 or more times a day', '3 مرات يوميًا أو أكثر'], ['1 à 2 fois par jour', '1 to 2 times a day', '1 إلى 2 مرة يوميًا'], ['2 à 3 fois par semaine', '2 to 3 times a week', '2 إلى 3 مرات أسبوعيًا'], ['Une fois par semaine ou moins', 'Once a week or less', 'مرة أسبوعيًا أو أقل'], ['Jamais', 'Not at all', 'أبدًا'],
  ])),
  scaleItem('act5', 'act', L('Le patient estime son asthme', 'The patient rates their asthma control', 'تقييم المريض للسيطرة على الربو'), freq([
    ['Pas contrôlé du tout', 'Not controlled at all', 'غير مسيطر عليه إطلاقًا'], ['Très peu contrôlé', 'Poorly controlled', 'مسيطر عليه قليلًا'], ['Un peu contrôlé', 'Somewhat controlled', 'مسيطر عليه نوعًا ما'], ['Bien contrôlé', 'Well controlled', 'مسيطر عليه جيدًا'], ['Totalement contrôlé', 'Completely controlled', 'مسيطر عليه تمامًا'],
  ])),
];

const ASTHMA_CONTROL: RecordTypeDef = {
  key: 'ASTHMA_CONTROL',
  module: 'LUNG',
  label: L('Contrôle de l\'asthme (ACT)', 'Asthma control (ACT)', 'السيطرة على الربو (ACT)'),
  sections: { act: S.act, history: S.history, treatment: S.treatment, notes: S.notes },
  fields: [
    ...ACT_ITEMS,
    { key: 'exacerbations', section: 'history', type: 'number', min: 0, max: 50, decimals: 0, label: L('Crises nécessitant une corticothérapie orale', 'Flare-ups needing oral steroids', 'نوبات احتاجت كورتيزون فموي') },
    { key: 'emergency', section: 'history', type: 'number', min: 0, max: 50, decimals: 0, label: L('Passages aux urgences / hospitalisations', 'Emergency visits / hospital stays', 'زيارات الطوارئ / الاستشفاء') },
    { key: 'step', section: 'treatment', type: 'select', carry: true, label: L('Palier de traitement (GINA)', 'Treatment step (GINA)', 'درجة العلاج (GINA)'), options: [1, 2, 3, 4, 5].map((n) => opt(`STEP${n}`, `Palier ${n}`, `Step ${n}`, `الدرجة ${n}`)) },
    { key: 'treatment', section: 'treatment', type: 'text', carry: true, maxLength: 400, label: L('Traitement de fond', 'Controller treatment', 'العلاج الوقائي') },
    { key: 'inhalerTechnique', section: 'treatment', type: 'select', label: L('Technique d\'inhalation', 'Inhaler technique', 'طريقة استعمال البخاخ'), options: [
      opt('GOOD', 'Correcte', 'Correct', 'صحيحة'), opt('CORRECTED', 'Corrigée pendant la consultation', 'Corrected today', 'صححت اليوم'), opt('POOR', 'Incorrecte', 'Incorrect', 'غير صحيحة'),
    ] },
    ...conclusionFields(),
  ],
  computed: [
    { key: 'act', section: 'act', label: L('Score ACT (/25)', 'ACT score (/25)', 'نتيجة ACT (/25)'), compute: (d) => itemsTotal(d, ACT_ITEMS.map((i) => i.key)) },
    { key: 'control', section: 'act', format: 'text', label: L('Contrôle', 'Control', 'السيطرة'), options: [
      opt('CONTROLLED', 'Asthme contrôlé', 'Well controlled', 'مسيطر عليه'),
      opt('PARTLY', 'Asthme partiellement contrôlé', 'Not well controlled', 'مسيطر عليه جزئيًا'),
      opt('UNCONTROLLED', 'Asthme non contrôlé', 'Very poorly controlled', 'غير مسيطر عليه'),
    ], compute: (d) => (!isNum(d.act) ? null : d.act >= 20 ? 'CONTROLLED' : d.act >= 16 ? 'PARTLY' : 'UNCONTROLLED') },
  ],
  flags: [
    { key: 'uncontrolled', level: 'danger', label: L('Asthme non contrôlé : vérifier observance et technique, puis augmenter le palier', 'Very poorly controlled: check adherence and technique, then step up', 'غير مسيطر عليه: التحقق من الالتزام والطريقة ثم رفع الدرجة'), when: (d) => d.control === 'UNCONTROLLED' },
    { key: 'partly', level: 'warning', label: L('Asthme partiellement contrôlé', 'Not well controlled', 'مسيطر عليه جزئيًا'), when: (d) => d.control === 'PARTLY' },
    { key: 'exacerbations', level: 'warning', label: L('Crises sévères dans l\'année', 'Severe flare-ups this year', 'نوبات شديدة هذا العام'), when: (d) => (d.exacerbations ?? 0) >= 1 || (d.emergency ?? 0) >= 1 },
    { key: 'technique', level: 'info', label: L('Technique d\'inhalation à reprendre', 'Inhaler technique to correct', 'تصحيح طريقة استعمال البخاخ'), when: (d) => d.inhalerTechnique === 'POOR' },
  ],
  charts: [{ field: 'act', normal: { min: 20 } }],
  summary: ['act', 'control', 'step', 'exacerbations'],
};

// ─── COPD ─────────────────────────────────────────────────────────────────

const zeroToFive = (left: L3, right: L3): SelectOption[] =>
  [0, 1, 2, 3, 4, 5].map((n) => ({ value: String(n), label: n === 0 ? { fr: `0 · ${left.fr}`, en: `0 · ${left.en}`, ar: `0 · ${left.ar}` } : n === 5 ? { fr: `5 · ${right.fr}`, en: `5 · ${right.en}`, ar: `5 · ${right.ar}` } : { fr: String(n), en: String(n), ar: String(n) } }));

const CAT_ITEMS = [
  scaleItem('cat1', 'cat', L('Toux', 'Cough', 'السعال'), zeroToFive(L('jamais', 'never', 'أبدًا'), L('tout le temps', 'all the time', 'طوال الوقت'))),
  scaleItem('cat2', 'cat', L('Glaires dans les bronches', 'Phlegm in the chest', 'البلغم في الصدر'), zeroToFive(L('aucune', 'none', 'لا شيء'), L('plein', 'full of it', 'ممتلئ'))),
  scaleItem('cat3', 'cat', L('Oppression thoracique', 'Chest tightness', 'ضيق الصدر'), zeroToFive(L('aucune', 'none', 'لا شيء'), L('très forte', 'very tight', 'شديد'))),
  scaleItem('cat4', 'cat', L('Essoufflement en montant une côte ou un étage', 'Breathless going up a hill or one flight of stairs', 'ضيق النفس عند صعود منحدر أو طابق'), zeroToFive(L('pas du tout', 'not at all', 'إطلاقًا'), L('très essoufflé', 'very breathless', 'ضيق شديد'))),
  scaleItem('cat5', 'cat', L('Limité dans les activités à la maison', 'Limited in activities at home', 'محدودية الأنشطة في البيت'), zeroToFive(L('pas du tout', 'not at all', 'إطلاقًا'), L('très limité', 'very limited', 'محدود جدًا'))),
  scaleItem('cat6', 'cat', L('Inquiet de sortir de chez soi', 'Worried about leaving home', 'القلق من مغادرة البيت'), zeroToFive(L('confiant', 'confident', 'واثق'), L('pas du tout confiant', 'not confident at all', 'غير واثق إطلاقًا'))),
  scaleItem('cat7', 'cat', L('Sommeil', 'Sleep', 'النوم'), zeroToFive(L('dort bien', 'sleeps soundly', 'ينام جيدًا'), L('dort mal', 'sleeps badly', 'ينام بصعوبة'))),
  scaleItem('cat8', 'cat', L('Énergie', 'Energy', 'الطاقة'), zeroToFive(L('plein d\'énergie', 'lots of energy', 'طاقة كبيرة'), L('aucune énergie', 'no energy', 'بلا طاقة'))),
];

export function copdGroup(d: { mmrc?: unknown; cat?: unknown; exacerbations?: unknown; hospitalisations?: unknown }): string | null {
  const ex = isNum(d.exacerbations) ? d.exacerbations : 0;
  const hosp = isNum(d.hospitalisations) ? d.hospitalisations : 0;
  if (ex >= 2 || hosp >= 1) return 'E';
  const mmrc = d.mmrc === undefined || d.mmrc === null ? NaN : Number(d.mmrc);
  if (!Number.isFinite(mmrc) && !isNum(d.cat)) return null;
  return (Number.isFinite(mmrc) && mmrc >= 2) || (isNum(d.cat) && d.cat >= 10) ? 'B' : 'A';
}

const COPD_ASSESSMENT: RecordTypeDef = {
  key: 'COPD_ASSESSMENT',
  module: 'LUNG',
  label: L('Bilan BPCO (CAT, mMRC)', 'COPD review (CAT, mMRC)', 'تقييم الانسداد الرئوي المزمن'),
  sections: { cat: S.cat, history: S.history, treatment: S.treatment, notes: S.notes },
  fields: [
    ...CAT_ITEMS,
    { key: 'mmrc', section: 'history', type: 'select', label: L('Dyspnée (mMRC)', 'Breathlessness (mMRC)', 'ضيق النفس (mMRC)'), options: [
      opt('0', '0 · Seulement à l\'effort intense', '0 · Only with strenuous exercise', '0 · عند الجهد الشديد فقط'),
      opt('1', '1 · En marchant vite ou en côte', '1 · Hurrying or walking up a slight hill', '1 · عند الإسراع أو صعود منحدر'),
      opt('2', '2 · Marche plus lentement que les gens de son âge', '2 · Walks slower than people of the same age', '2 · يمشي أبطأ من أقرانه'),
      opt('3', '3 · S\'arrête après 100 m', '3 · Stops after 100 m', '3 · يتوقف بعد 100 متر'),
      opt('4', '4 · Trop essoufflé pour sortir ou s\'habiller', '4 · Too breathless to leave home or dress', '4 · لا يستطيع الخروج أو ارتداء الملابس'),
    ] },
    { key: 'exacerbations', section: 'history', type: 'number', min: 0, max: 50, decimals: 0, label: L('Exacerbations modérées (antibiotiques / corticoïdes)', 'Moderate flare-ups (antibiotics / steroids)', 'نوبات متوسطة') },
    { key: 'hospitalisations', section: 'history', type: 'number', min: 0, max: 50, decimals: 0, label: L('Hospitalisations pour exacerbation', 'Hospital stays for a flare-up', 'الاستشفاء بسبب نوبة') },
    { key: 'smoking', section: 'treatment', type: 'select', carry: true, label: L('Tabac', 'Smoking', 'التدخين'), options: [
      opt('CURRENT', 'Fumeur actif', 'Smokes', 'مدخن'), opt('FORMER', 'Sevré', 'Quit', 'أقلع'), opt('NEVER', 'Jamais fumé', 'Never smoked', 'لم يدخن'),
    ] },
    { key: 'treatment', section: 'treatment', type: 'text', carry: true, maxLength: 400, label: L('Traitement inhalé', 'Inhaled treatment', 'العلاج الاستنشاقي') },
    { key: 'rehab', section: 'treatment', type: 'boolean', label: L('Réhabilitation respiratoire', 'Pulmonary rehabilitation', 'إعادة التأهيل التنفسي') },
    ...conclusionFields(),
  ],
  computed: [
    { key: 'cat', section: 'cat', label: L('Score CAT (/40)', 'CAT score (/40)', 'نتيجة CAT (/40)'), compute: (d) => itemsTotal(d, CAT_ITEMS.map((i) => i.key)) },
    { key: 'catImpact', section: 'cat', format: 'text', label: L('Retentissement', 'Impact', 'التأثير'), options: [
      opt('LOW', 'Faible', 'Low', 'منخفض'), opt('MEDIUM', 'Moyen', 'Medium', 'متوسط'), opt('HIGH', 'Élevé', 'High', 'مرتفع'), opt('VERY_HIGH', 'Très élevé', 'Very high', 'مرتفع جدًا'),
    ], compute: (d) => (!isNum(d.cat) ? null : d.cat < 10 ? 'LOW' : d.cat <= 20 ? 'MEDIUM' : d.cat <= 30 ? 'HIGH' : 'VERY_HIGH') },
    { key: 'group', section: 'history', format: 'text', label: L('Groupe GOLD', 'GOLD group', 'مجموعة GOLD'), options: [
      opt('A', 'A : peu symptomatique, peu d\'exacerbations', 'A: few symptoms, few flare-ups', 'A: أعراض قليلة'),
      opt('B', 'B : symptomatique, peu d\'exacerbations', 'B: more symptoms, few flare-ups', 'B: أعراض أكثر'),
      opt('E', 'E : exacerbateur', 'E: frequent flare-ups', 'E: نوبات متكررة'),
    ], compute: (d) => copdGroup(d) },
  ],
  flags: [
    { key: 'exacerbator', level: 'danger', label: L('Patient exacerbateur (groupe E)', 'Frequent flare-ups (group E)', 'نوبات متكررة (المجموعة E)'), when: (d) => d.group === 'E' },
    { key: 'smoking', level: 'warning', label: L('Tabagisme actif : sevrage prioritaire', 'Still smoking: quitting comes first', 'لا يزال يدخن: الإقلاع أولًا'), when: (d) => d.smoking === 'CURRENT' },
    { key: 'rehab', level: 'info', label: L('Dyspnée mMRC ≥ 2 : réhabilitation respiratoire', 'mMRC ≥ 2: pulmonary rehabilitation', 'mMRC ≥ 2: إعادة التأهيل التنفسي'), when: (d) => Number(d.mmrc) >= 2 && !d.rehab },
  ],
  charts: [{ field: 'cat', normal: { max: 10 } }],
  summary: ['cat', 'mmrc', 'group', 'exacerbations'],
};

// ─── Sleep study ──────────────────────────────────────────────────────────

const SLEEP_STUDY: RecordTypeDef = {
  key: 'SLEEP_STUDY',
  module: 'LUNG',
  attachments: true,
  label: L('Apnée du sommeil', 'Sleep apnoea', 'انقطاع النفس أثناء النوم'),
  sections: { study: S.study, cpap: S.cpap, notes: S.notes },
  fields: [
    { key: 'kind', section: 'study', type: 'select', label: L('Examen', 'Test', 'الفحص'), options: [
      opt('POLYGRAPHY', 'Polygraphie ventilatoire', 'Home sleep test (polygraphy)', 'تخطيط التنفس'),
      opt('PSG', 'Polysomnographie', 'Polysomnography', 'تخطيط النوم الكامل'),
      opt('FOLLOWUP', 'Suivi sous PPC (sans enregistrement)', 'CPAP follow-up (no recording)', 'متابعة تحت الجهاز'),
    ] },
    { key: 'ahi', section: 'study', type: 'number', unit: '/h', min: 0, max: 150, decimals: 1, label: L('Index d\'apnées-hypopnées (IAH)', 'Apnoea-hypopnoea index (AHI)', 'مؤشر انقطاع النفس (AHI)') },
    { key: 'odi', section: 'study', type: 'number', unit: '/h', min: 0, max: 150, decimals: 1, label: L('Index de désaturation (ODI)', 'Oxygen desaturation index (ODI)', 'مؤشر انخفاض الأكسجين (ODI)') },
    { key: 'spo2Min', section: 'study', type: 'number', unit: '%', min: 40, max: 100, decimals: 0, label: L('SpO2 minimale', 'Lowest SpO2', 'أدنى تشبع') },
    { key: 't90', section: 'study', type: 'number', unit: '%', min: 0, max: 100, decimals: 1, label: L('Temps sous 90 % (T90)', 'Time below 90 % (T90)', 'الوقت تحت 90 %') },
    { key: 'epworth', section: 'study', type: 'number', min: 0, max: 24, decimals: 0, label: L('Score d\'Epworth (/24)', 'Epworth score (/24)', 'مقياس إبوورث (/24)') },
    { key: 'cpap', section: 'cpap', type: 'select', carry: true, label: L('Traitement', 'Treatment', 'العلاج'), options: [
      opt('NONE', 'Aucun', 'None', 'لا يوجد'), opt('CPAP', 'PPC', 'CPAP', 'جهاز CPAP'), opt('MAD', 'Orthèse d\'avancée mandibulaire', 'Mouth guard (mandibular device)', 'جهاز تقديم الفك'), opt('POSITIONAL', 'Traitement positionnel', 'Positional therapy', 'علاج وضعي'),
    ] },
    { key: 'cpapHours', section: 'cpap', type: 'number', unit: 'h', min: 0, max: 24, decimals: 1, label: L('Utilisation moyenne', 'Average use', 'متوسط الاستعمال'), showIf: { field: 'cpap', in: ['CPAP'] } },
    { key: 'residualAhi', section: 'cpap', type: 'number', unit: '/h', min: 0, max: 100, decimals: 1, label: L('IAH résiduel', 'Residual AHI', 'AHI المتبقي'), showIf: { field: 'cpap', in: ['CPAP'] } },
    { key: 'pressure', section: 'cpap', type: 'number', unit: 'cmH2O', min: 4, max: 25, decimals: 1, carry: true, label: L('Pression', 'Pressure', 'الضغط'), showIf: { field: 'cpap', in: ['CPAP'] } },
    ...conclusionFields(),
  ],
  computed: [
    { key: 'severity', section: 'study', format: 'text', label: L('Sévérité', 'Severity', 'الشدة'), options: [
      opt('NORMAL', 'Pas d\'apnée du sommeil', 'No sleep apnoea', 'لا يوجد انقطاع نفس'),
      opt('MILD', 'Légère', 'Mild', 'خفيف'), opt('MODERATE', 'Modérée', 'Moderate', 'متوسط'), opt('SEVERE', 'Sévère', 'Severe', 'شديد'),
    ], compute: (d) => (!isNum(d.ahi) ? null : d.ahi < 5 ? 'NORMAL' : d.ahi < 15 ? 'MILD' : d.ahi < 30 ? 'MODERATE' : 'SEVERE') },
  ],
  flags: [
    { key: 'severe', level: 'danger', label: L('Apnée du sommeil sévère', 'Severe sleep apnoea', 'انقطاع نفس شديد'), when: (d) => d.severity === 'SEVERE' && d.kind !== 'FOLLOWUP' },
    { key: 'sleepy', level: 'warning', label: L('Somnolence diurne excessive (Epworth > 10) : prudence au volant', 'Excessive daytime sleepiness (Epworth > 10): care when driving', 'نعاس نهاري مفرط: الحذر عند القيادة'), when: (d) => (d.epworth ?? 0) > 10 },
    { key: 'adherence', level: 'warning', label: L('Observance PPC insuffisante (< 4 h/nuit)', 'CPAP used less than 4 h a night', 'استعمال الجهاز أقل من 4 ساعات'), when: (d) => d.cpap === 'CPAP' && isNum(d.cpapHours) && d.cpapHours < 4 },
    { key: 'residual', level: 'info', label: L('IAH résiduel ≥ 10 sous PPC : vérifier masque et pression', 'Residual AHI ≥ 10 on CPAP: check mask and pressure', 'AHI متبقٍ ≥ 10: فحص القناع والضغط'), when: (d) => d.cpap === 'CPAP' && (d.residualAhi ?? 0) >= 10 },
  ],
  charts: [{ field: 'ahi', normal: { max: 5 } }, { field: 'cpapHours', normal: { min: 4 } }],
  summary: ['ahi', 'severity', 'epworth', 'cpapHours'],
};

// ─── Oxygen therapy ───────────────────────────────────────────────────────

const OXYGEN_THERAPY: RecordTypeDef = {
  key: 'OXYGEN_THERAPY',
  module: 'LUNG',
  label: L('Oxygénothérapie', 'Oxygen therapy', 'العلاج بالأكسجين'),
  sections: { gas: S.gas, oxygen: S.oxygen, notes: S.notes },
  fields: [
    { key: 'spo2Rest', section: 'gas', type: 'number', unit: '%', min: 50, max: 100, decimals: 0, label: L('SpO2 au repos (air ambiant)', 'Resting SpO2 (room air)', 'التشبع في الراحة') },
    { key: 'pao2', section: 'gas', type: 'number', unit: 'mmHg', min: 20, max: 150, decimals: 0, label: L('PaO2', 'PaO2', 'PaO2') },
    { key: 'paco2', section: 'gas', type: 'number', unit: 'mmHg', min: 15, max: 120, decimals: 0, label: L('PaCO2', 'PaCO2', 'PaCO2') },
    { key: 'corPulmonale', section: 'gas', type: 'boolean', carry: true, label: L('Cœur pulmonaire / polyglobulie', 'Cor pulmonale / polycythaemia', 'قلب رئوي / كثرة الكريات') },
    { key: 'device', section: 'oxygen', type: 'select', carry: true, label: L('Source', 'Supply', 'المصدر'), options: [
      opt('CONCENTRATOR', 'Concentrateur fixe', 'Home concentrator', 'مكثف منزلي'),
      opt('PORTABLE', 'Concentrateur portable', 'Portable concentrator', 'مكثف محمول'),
      opt('LIQUID', 'Oxygène liquide', 'Liquid oxygen', 'أكسجين سائل'),
      opt('CYLINDER', 'Bouteilles', 'Cylinders', 'أسطوانات'),
    ] },
    { key: 'flowRest', section: 'oxygen', type: 'number', unit: 'L/min', min: 0.5, max: 15, decimals: 1, carry: true, label: L('Débit au repos', 'Flow at rest', 'التدفق في الراحة') },
    { key: 'flowExercise', section: 'oxygen', type: 'number', unit: 'L/min', min: 0.5, max: 15, decimals: 1, carry: true, label: L('Débit à l\'effort', 'Flow on exertion', 'التدفق عند الجهد') },
    { key: 'hoursPerDay', section: 'oxygen', type: 'number', unit: 'h', min: 0, max: 24, decimals: 0, label: L('Durée quotidienne', 'Hours a day', 'الساعات يوميًا') },
    { key: 'spo2OnO2', section: 'oxygen', type: 'number', unit: '%', min: 50, max: 100, decimals: 0, label: L('SpO2 sous oxygène', 'SpO2 on oxygen', 'التشبع مع الأكسجين') },
    ...conclusionFields(),
  ],
  flags: [
    { key: 'ltot', level: 'info', label: L('Critères d\'oxygénothérapie de longue durée réunis', 'Long-term oxygen criteria met', 'معايير العلاج بالأكسجين طويل الأمد متوفرة'),
      when: (d) => isNum(d.pao2) && (d.pao2 <= 55 || (d.pao2 <= 60 && d.corPulmonale === true)) },
    { key: 'hypercapnia', level: 'warning', label: L('Hypercapnie : prudence avec les débits élevés, discuter la ventilation', 'High CO2: careful with high flows, consider ventilation', 'ارتفاع CO2: الحذر من التدفق العالي'), when: (d) => (d.paco2 ?? 0) >= 45 },
    { key: 'hours', level: 'warning', label: L('Moins de 15 h/jour : bénéfice insuffisant', 'Under 15 h a day: too little to help', 'أقل من 15 ساعة يوميًا: فائدة غير كافية'), when: (d) => isNum(d.hoursPerDay) && d.hoursPerDay < 15 },
    { key: 'target', level: 'info', label: L('SpO2 sous O2 < 90 % : augmenter le débit', 'SpO2 on oxygen < 90 %: raise the flow', 'التشبع < 90 %: زيادة التدفق'), when: (d) => isNum(d.spo2OnO2) && d.spo2OnO2 < 90 },
  ],
  charts: [{ field: 'pao2', normal: { min: 60 } }, { field: 'spo2Rest', normal: { min: 92 } }],
  summary: ['spo2Rest', 'pao2', 'flowRest', 'hoursPerDay'],
};

export const LUNG_RECORD_TYPES: RecordTypeDef[] = [SPIROMETRY, ASTHMA_CONTROL, COPD_ASSESSMENT, SLEEP_STUDY, OXYGEN_THERAPY];
