/**
 * Digestive system (module GI: gastroenterology, hepatology): endoscopy report
 * (printable), hepatitis / liver follow-up with FIB-4, and inflammatory bowel
 * disease activity (Harvey-Bradshaw for Crohn's disease, partial Mayo for
 * ulcerative colitis).
 *
 * References (check before relying on them):
 * - Boston bowel preparation scale: 3 segments scored 0–3, total 0–9;
 *   adequate when total ≥ 6 and every segment ≥ 2.
 * - FIB-4 = age × AST / (platelets [10⁹/L] × √ALT): < 1.30 advanced fibrosis
 *   unlikely, > 2.67 likely (between: elastography). Less reliable < 35 y and
 *   > 65 y (lower cut-off 2.0 after 65).
 * - Liver stiffness (FibroScan, viral hepatitis, indicative): < 7 kPa F0–F1,
 *   7–9.5 F2, 9.5–12.5 F3, ≥ 12.5 F4 (cirrhosis).
 * - Harvey-Bradshaw index: < 5 remission, 5–7 mild, 8–16 moderate, > 16 severe.
 * - Partial Mayo score (0–9): ≤ 1 remission, 2–4 mild, 5–6 moderate, 7–9 severe.
 * - Faecal calprotectin > 250 µg/g suggests active inflammation.
 */
import { ageOn } from './engine';
import { L, opt, conclusionFields, isNum, round, scaleItem, itemsTotal } from './helpers';
import type { RecordTypeDef, SelectOption } from './types';

const S = {
  exam: L('Examen', 'Procedure', 'الفحص'),
  prep: L('Préparation colique (Boston)', 'Bowel preparation (Boston)', 'تحضير القولون (Boston)'),
  findings: L('Résultats', 'Findings', 'النتائج'),
  virus: L('Virologie', 'Virology', 'الفيروسات'),
  liver: L('Bilan hépatique et fibrose', 'Liver tests and fibrosis', 'تحاليل الكبد والتليف'),
  activity: L('Activité de la maladie', 'Disease activity', 'نشاط المرض'),
  treatment: L('Traitement', 'Treatment', 'العلاج'),
  notes: L('Conclusion', 'Conclusion', 'الخلاصة'),
};

// ─── Endoscopy ────────────────────────────────────────────────────────────

const BOSTON: SelectOption[] = [
  opt('0', '0 · Non préparé, muqueuse non vue', '0 · Unprepared, mucosa not seen', '0 · غير محضر'),
  opt('1', '1 · Partiellement visible', '1 · Partly seen', '1 · مرئي جزئيًا'),
  opt('2', '2 · Résidus minimes, bien visible', '2 · Minor residue, well seen', '2 · بقايا قليلة'),
  opt('3', '3 · Parfaitement visible', '3 · Entire mucosa seen', '3 · مرئي بالكامل'),
];
const isColon = { field: 'kind', in: ['COLONOSCOPY', 'SIGMOIDOSCOPY'] };

const ENDOSCOPY: RecordTypeDef = {
  key: 'ENDOSCOPY',
  module: 'GI',
  printable: true,
  attachments: true,
  label: L('Compte rendu d\'endoscopie', 'Endoscopy report', 'تقرير التنظير'),
  sections: { exam: S.exam, prep: S.prep, findings: S.findings, notes: S.notes },
  fields: [
    { key: 'kind', section: 'exam', type: 'select', required: true, label: L('Examen', 'Procedure', 'الفحص'), options: [
      opt('GASTROSCOPY', 'Fibroscopie œso-gastro-duodénale', 'Upper endoscopy (gastroscopy)', 'تنظير المعدة'),
      opt('COLONOSCOPY', 'Coloscopie', 'Colonoscopy', 'تنظير القولون'),
      opt('SIGMOIDOSCOPY', 'Rectosigmoïdoscopie', 'Sigmoidoscopy', 'تنظير السيني'),
      opt('ERCP', 'CPRE', 'ERCP', 'تنظير القنوات الصفراوية'),
      opt('EUS', 'Écho-endoscopie', 'Endoscopic ultrasound', 'التنظير بالموجات فوق الصوتية'),
    ] },
    { key: 'indication', section: 'exam', type: 'text', maxLength: 300, label: L('Indication', 'Reason', 'سبب الفحص') },
    { key: 'sedation', section: 'exam', type: 'select', label: L('Anesthésie', 'Sedation', 'التخدير'), options: [
      opt('NONE', 'Sans', 'None', 'بدون'), opt('LOCAL', 'Anesthésie locale (pharynx)', 'Throat spray', 'تخدير موضعي'), opt('SEDATION', 'Sédation', 'Sedation', 'تهدئة'), opt('GENERAL', 'Anesthésie générale', 'General anaesthesia', 'تخدير عام'),
    ] },
    { key: 'reached', section: 'exam', type: 'select', label: L('Progression', 'Extent', 'المدى'), showIf: isColon, options: [
      opt('CAECUM', 'Cæcum atteint', 'Caecum reached', 'الوصول إلى الأعور'), opt('ILEUM', 'Iléon intubé', 'Ileum reached', 'الوصول إلى اللفائفي'), opt('INCOMPLETE', 'Incomplète', 'Incomplete', 'غير مكتمل'),
    ] },
    { key: 'bbpsRight', section: 'prep', type: 'select', display: 'scale', options: BOSTON, showIf: isColon, label: L('Côlon droit', 'Right colon', 'القولون الأيمن') },
    { key: 'bbpsTransverse', section: 'prep', type: 'select', display: 'scale', options: BOSTON, showIf: isColon, label: L('Côlon transverse', 'Transverse colon', 'القولون المستعرض') },
    { key: 'bbpsLeft', section: 'prep', type: 'select', display: 'scale', options: BOSTON, showIf: isColon, label: L('Côlon gauche', 'Left colon', 'القولون الأيسر') },
    { key: 'findings', section: 'findings', type: 'multi', label: L('Lésions', 'Findings', 'الآفات'), options: [
      opt('NORMAL', 'Examen normal', 'Normal', 'طبيعي'),
      opt('OESOPHAGITIS', 'Œsophagite', 'Oesophagitis', 'التهاب المريء'),
      opt('BARRETT', 'Endobrachyœsophage (Barrett)', 'Barrett\'s oesophagus', 'مريء باريت'),
      opt('VARICES', 'Varices œsophagiennes', 'Oesophageal varices', 'دوالي المريء'),
      opt('GASTRITIS', 'Gastrite', 'Gastritis', 'التهاب المعدة'),
      opt('ULCER', 'Ulcère', 'Ulcer', 'قرحة'),
      opt('POLYP', 'Polype(s)', 'Polyp(s)', 'سليلة'),
      opt('DIVERTICULA', 'Diverticules', 'Diverticula', 'رتوج'),
      opt('COLITIS', 'Colite', 'Colitis', 'التهاب القولون'),
      opt('HAEMORRHOIDS', 'Hémorroïdes', 'Haemorrhoids', 'البواسير'),
      opt('TUMOUR', 'Lésion tumorale', 'Tumour', 'ورم'),
      opt('BLEEDING', 'Saignement actif', 'Active bleeding', 'نزيف نشط'),
    ] },
    { key: 'polyps', section: 'findings', type: 'number', min: 0, max: 100, decimals: 0, label: L('Nombre de polypes', 'Number of polyps', 'عدد السلائل'), showIf: { field: 'findings', in: ['POLYP'] } },
    { key: 'largestPolyp', section: 'findings', type: 'number', unit: 'mm', min: 1, max: 100, decimals: 0, label: L('Plus gros polype', 'Largest polyp', 'أكبر سليلة'), showIf: { field: 'findings', in: ['POLYP'] } },
    { key: 'description', section: 'findings', type: 'text', multiline: true, maxLength: 3000, label: L('Description', 'Description', 'الوصف') },
    { key: 'biopsies', section: 'findings', type: 'select', label: L('Biopsies', 'Biopsies', 'الخزعات'), options: [
      opt('NONE', 'Aucune', 'None', 'لا يوجد'), opt('DONE', 'Réalisées', 'Taken', 'أُخذت'), opt('HP', 'Biopsies + recherche d\'Helicobacter', 'Taken + H. pylori test', 'خزعات + جرثومة المعدة'),
    ] },
    { key: 'procedure', section: 'findings', type: 'multi', label: L('Geste thérapeutique', 'Treatment given', 'الإجراء العلاجي'), options: [
      opt('POLYPECTOMY', 'Polypectomie', 'Polyp removal', 'استئصال سليلة'), opt('BANDING', 'Ligature de varices', 'Variceal banding', 'ربط الدوالي'),
      opt('HAEMOSTASIS', 'Hémostase', 'Bleeding control', 'إيقاف النزيف'), opt('DILATATION', 'Dilatation', 'Dilatation', 'توسيع'), opt('FOREIGN_BODY', 'Extraction de corps étranger', 'Foreign body removed', 'إزالة جسم غريب'),
    ] },
    { key: 'complications', section: 'findings', type: 'select', label: L('Complications', 'Complications', 'المضاعفات'), options: [
      opt('NONE', 'Aucune', 'None', 'لا يوجد'), opt('BLEEDING', 'Saignement', 'Bleeding', 'نزيف'), opt('PERFORATION', 'Perforation', 'Perforation', 'انثقاب'), opt('OTHER', 'Autre', 'Other', 'أخرى'),
    ] },
    ...conclusionFields(),
  ],
  computed: [
    { key: 'bbps', section: 'prep', label: L('Score de Boston (/9)', 'Boston score (/9)', 'نتيجة Boston (/9)'), compute: (d) => itemsTotal(d, ['bbpsRight', 'bbpsTransverse', 'bbpsLeft']) },
  ],
  flags: [
    { key: 'tumour', level: 'danger', label: L('Lésion tumorale : résultats histologiques à récupérer', 'Tumour: follow up the pathology result', 'ورم: متابعة نتيجة التشريح المرضي'), when: (d) => (d.findings ?? []).includes('TUMOUR') },
    { key: 'complication', level: 'danger', label: L('Complication de l\'examen', 'Procedure complication', 'مضاعفة الفحص'), when: (d) => !!d.complications && d.complications !== 'NONE' },
    { key: 'prep', level: 'warning', label: L('Préparation insuffisante : coloscopie à refaire', 'Poor preparation: repeat the colonoscopy', 'تحضير غير كافٍ: إعادة التنظير'),
      when: (d) => isNum(d.bbps) && (d.bbps < 6 || ['bbpsRight', 'bbpsTransverse', 'bbpsLeft'].some((k) => Number(d[k]) < 2)) },
    { key: 'incomplete', level: 'warning', label: L('Coloscopie incomplète', 'Incomplete colonoscopy', 'تنظير غير مكتمل'), when: (d) => d.reached === 'INCOMPLETE' },
    { key: 'polyps', level: 'info', label: L('Polypes : surveillance selon l\'histologie (≥ 3 ou ≥ 10 mm : contrôle à 3 ans)', 'Polyps: surveillance depends on pathology (≥ 3 or ≥ 10 mm: 3 years)', 'سلائل: المراقبة حسب التشريح'),
      when: (d) => (d.polyps ?? 0) >= 3 || (d.largestPolyp ?? 0) >= 10 },
  ],
  summary: ['kind', 'findings', 'bbps', 'biopsies'],
  normal: {
    findings: ['NORMAL'],
    biopsies: 'NONE',
    complications: 'NONE',
    conclusion: L('Examen endoscopique normal.', 'Normal endoscopy.', 'تنظير طبيعي.'),
  },
};

// ─── Hepatitis / liver follow-up ──────────────────────────────────────────

export function fib4(age: number | null, ast: unknown, alt: unknown, platelets: unknown): number | null {
  if (!isNum(age) || !isNum(ast) || !isNum(alt) || !isNum(platelets) || alt <= 0 || platelets <= 0) return null;
  return round((age * ast) / (platelets * Math.sqrt(alt)), 2);
}
export function stiffnessStage(kpa: unknown): string | null {
  if (!isNum(kpa)) return null;
  if (kpa < 7) return 'F0_F1';
  if (kpa < 9.5) return 'F2';
  if (kpa < 12.5) return 'F3';
  return 'F4';
}

const LIVER_FOLLOWUP: RecordTypeDef = {
  key: 'LIVER_FOLLOWUP',
  module: 'GI',
  label: L('Suivi hépatique (hépatites)', 'Liver follow-up (hepatitis)', 'متابعة الكبد (التهاب الكبد)'),
  sections: { virus: S.virus, liver: S.liver, treatment: S.treatment, notes: S.notes },
  fields: [
    { key: 'disease', section: 'virus', type: 'select', carry: true, label: L('Hépatopathie', 'Liver disease', 'مرض الكبد'), options: [
      opt('HBV', 'Hépatite B', 'Hepatitis B', 'التهاب الكبد ب'), opt('HCV', 'Hépatite C', 'Hepatitis C', 'التهاب الكبد ج'), opt('HDV', 'Hépatite B + Delta', 'Hepatitis B + D', 'التهاب الكبد ب + د'),
      opt('MASLD', 'Stéatose métabolique (MASLD)', 'Fatty liver (MASLD)', 'الكبد الدهني'), opt('ALCOHOL', 'Alcool', 'Alcohol', 'الكحول'), opt('AUTOIMMUNE', 'Auto-immune', 'Autoimmune', 'مناعي ذاتي'), opt('OTHER', 'Autre', 'Other', 'أخرى'),
    ] },
    { key: 'viralLoad', section: 'virus', type: 'number', unit: 'UI/mL', min: 0, max: 1e10, decimals: 0, label: L('Charge virale', 'Viral load', 'الحمل الفيروسي'), hint: L('0 = indétectable', '0 = undetectable', '0 = غير قابل للكشف') },
    { key: 'hbeAg', section: 'virus', type: 'select', label: L('AgHBe', 'HBeAg', 'HBeAg'), showIf: { field: 'disease', in: ['HBV', 'HDV'] }, options: [opt('POS', 'Positif', 'Positive', 'موجب'), opt('NEG', 'Négatif', 'Negative', 'سالب')] },
    { key: 'ast', section: 'liver', type: 'number', unit: 'UI/L', min: 1, max: 10000, decimals: 0, label: L('ASAT', 'AST', 'AST') },
    { key: 'alt', section: 'liver', type: 'number', unit: 'UI/L', min: 1, max: 10000, decimals: 0, label: L('ALAT', 'ALT', 'ALT') },
    { key: 'platelets', section: 'liver', type: 'number', unit: 'G/L', min: 1, max: 2000, decimals: 0, label: L('Plaquettes', 'Platelets', 'الصفائح') },
    { key: 'stiffness', section: 'liver', type: 'number', unit: 'kPa', min: 1, max: 75, decimals: 1, label: L('Élastométrie (FibroScan)', 'Liver stiffness (FibroScan)', 'مرونة الكبد (FibroScan)') },
    { key: 'ultrasound', section: 'liver', type: 'select', label: L('Échographie', 'Ultrasound', 'الأشعة الصوتية'), options: [
      opt('NORMAL', 'Normale', 'Normal', 'طبيعية'), opt('STEATOSIS', 'Stéatose', 'Fatty liver', 'كبد دهني'), opt('DYSMORPHIA', 'Foie dysmorphique', 'Cirrhotic-looking liver', 'كبد متشمع المظهر'), opt('NODULE', 'Nodule', 'Nodule', 'عقدة'), opt('NOT_DONE', 'Non faite', 'Not done', 'لم تجر'),
    ] },
    { key: 'treatment', section: 'treatment', type: 'text', carry: true, maxLength: 300, label: L('Traitement antiviral', 'Antiviral treatment', 'العلاج المضاد للفيروسات') },
    ...conclusionFields(),
  ],
  computed: [
    { key: 'fib4', section: 'liver', decimals: 2, label: L('FIB-4', 'FIB-4', 'FIB-4'), compute: (d, ctx) => fib4(ageOn(ctx.patient.dateOfBirth, ctx.recordedOn), d.ast, d.alt, d.platelets) },
    { key: 'fib4Level', section: 'liver', format: 'text', label: L('Fibrose (FIB-4)', 'Fibrosis (FIB-4)', 'التليف (FIB-4)'), options: [
      opt('LOW', 'Fibrose avancée peu probable', 'Advanced fibrosis unlikely', 'تليف متقدم غير مرجح'),
      opt('GREY', 'Zone grise : élastométrie', 'Grey zone: do elastography', 'منطقة رمادية: قياس المرونة'),
      opt('HIGH', 'Fibrose avancée probable', 'Advanced fibrosis likely', 'تليف متقدم مرجح'),
    ], compute: (d, ctx) => {
      if (!isNum(d.fib4)) return null;
      const age = ageOn(ctx.patient.dateOfBirth, ctx.recordedOn) ?? 0;
      const low = age > 65 ? 2.0 : 1.3;
      return d.fib4 < low ? 'LOW' : d.fib4 > 2.67 ? 'HIGH' : 'GREY';
    } },
    { key: 'stiffnessStage', section: 'liver', format: 'text', label: L('Stade (élastométrie)', 'Stage (elastography)', 'المرحلة (المرونة)'), options: [
      opt('F0_F1', 'F0-F1', 'F0-F1', 'F0-F1'), opt('F2', 'F2', 'F2', 'F2'), opt('F3', 'F3', 'F3', 'F3'), opt('F4', 'F4 (cirrhose)', 'F4 (cirrhosis)', 'F4 (تشمع)'),
    ], compute: (d) => stiffnessStage(d.stiffness) },
  ],
  flags: [
    { key: 'cirrhosis', level: 'danger', label: L('Cirrhose probable : dépistage du carcinome hépatocellulaire (écho / 6 mois) et des varices', 'Likely cirrhosis: liver cancer screening (ultrasound every 6 months) and varices', 'تشمع محتمل: فحص سرطان الكبد كل 6 أشهر'),
      when: (d) => d.stiffnessStage === 'F4' || d.ultrasound === 'DYSMORPHIA' },
    { key: 'nodule', level: 'danger', label: L('Nodule hépatique : imagerie de caractérisation', 'Liver nodule: further imaging', 'عقدة كبدية: تصوير إضافي'), when: (d) => d.ultrasound === 'NODULE' },
    { key: 'fibrosis', level: 'warning', label: L('Fibrose avancée probable (FIB-4)', 'Advanced fibrosis likely (FIB-4)', 'تليف متقدم مرجح'), when: (d) => d.fib4Level === 'HIGH' },
  ],
  charts: [{ field: 'viralLoad' }, { field: 'alt' }, { field: 'stiffness', normal: { max: 7 } }],
  summary: ['disease', 'viralLoad', 'alt', 'fib4', 'stiffness'],
};

// ─── Inflammatory bowel disease ───────────────────────────────────────────

const isCrohn = { field: 'disease', in: ['CROHN'] };
const isUc = { field: 'disease', in: ['UC'] };

export function hbiLevel(v: number | null): string | null {
  if (!isNum(v)) return null;
  return v < 5 ? 'REMISSION' : v <= 7 ? 'MILD' : v <= 16 ? 'MODERATE' : 'SEVERE';
}
export function mayoLevel(v: number | null): string | null {
  if (!isNum(v)) return null;
  return v <= 1 ? 'REMISSION' : v <= 4 ? 'MILD' : v <= 6 ? 'MODERATE' : 'SEVERE';
}
const ACTIVITY: SelectOption[] = [
  opt('REMISSION', 'Rémission', 'Remission', 'هدأة'), opt('MILD', 'Poussée légère', 'Mild flare', 'نوبة خفيفة'),
  opt('MODERATE', 'Poussée modérée', 'Moderate flare', 'نوبة متوسطة'), opt('SEVERE', 'Poussée sévère', 'Severe flare', 'نوبة شديدة'),
];
const sc = (key: string, label: any, opts: Array<[string, string, string]>, showIf: any) => ({
  ...scaleItem(key, 'activity', label, opts.map(([fr, en, ar], i) => opt(String(i), `${i} · ${fr}`, `${i} · ${en}`, `${i} · ${ar}`))), required: false, showIf,
});

const IBD_REVIEW: RecordTypeDef = {
  key: 'IBD_REVIEW',
  module: 'GI',
  label: L('MICI : activité (Crohn, RCH)', 'IBD activity (Crohn\'s, UC)', 'نشاط داء الأمعاء الالتهابي'),
  sections: { activity: S.activity, treatment: S.treatment, notes: S.notes },
  fields: [
    { key: 'disease', section: 'activity', type: 'select', carry: true, required: true, label: L('Maladie', 'Disease', 'المرض'), options: [
      opt('CROHN', 'Maladie de Crohn', 'Crohn\'s disease', 'داء كرون'), opt('UC', 'Rectocolite hémorragique', 'Ulcerative colitis', 'التهاب القولون التقرحي'),
    ] },
    sc('hbiWellbeing', L('État général', 'General well-being', 'الحالة العامة'), [['Très bon', 'Very well', 'جيد جدًا'], ['Assez bon', 'Slightly below par', 'جيد نوعًا ما'], ['Médiocre', 'Poor', 'ضعيف'], ['Mauvais', 'Very poor', 'سيئ'], ['Très mauvais', 'Terrible', 'سيئ جدًا']], isCrohn),
    sc('hbiPain', L('Douleurs abdominales', 'Abdominal pain', 'ألم البطن'), [['Aucune', 'None', 'لا يوجد'], ['Légères', 'Mild', 'خفيف'], ['Moyennes', 'Moderate', 'متوسط'], ['Intenses', 'Severe', 'شديد']], isCrohn),
    { key: 'hbiStools', section: 'activity', type: 'number', min: 0, max: 50, decimals: 0, showIf: isCrohn, label: L('Selles liquides par jour', 'Liquid stools a day', 'البراز السائل يوميًا') },
    sc('hbiMass', L('Masse abdominale', 'Abdominal mass', 'كتلة بطنية'), [['Aucune', 'None', 'لا يوجد'], ['Douteuse', 'Dubious', 'مشكوك فيها'], ['Certaine', 'Definite', 'مؤكدة'], ['Certaine et sensible', 'Definite and tender', 'مؤكدة ومؤلمة']], isCrohn),
    { key: 'hbiComplications', section: 'activity', type: 'multi', showIf: isCrohn, label: L('Complications (1 point chacune)', 'Complications (1 point each)', 'المضاعفات (نقطة لكل منها)'), options: [
      opt('ARTHRALGIA', 'Arthralgies', 'Joint pain', 'آلام المفاصل'), opt('UVEITIS', 'Uvéite', 'Uveitis', 'التهاب العنبية'), opt('ERYTHEMA', 'Érythème noueux', 'Erythema nodosum', 'الحمامى العقدية'),
      opt('APHTHAE', 'Aphtes', 'Mouth ulcers', 'تقرحات الفم'), opt('PYODERMA', 'Pyoderma gangrenosum', 'Pyoderma gangrenosum', 'تقيح الجلد'), opt('FISSURE', 'Fissure anale', 'Anal fissure', 'شق شرجي'),
      opt('FISTULA', 'Nouvelle fistule', 'New fistula', 'ناسور جديد'), opt('ABSCESS', 'Abcès', 'Abscess', 'خراج'),
    ] },
    sc('mayoStool', L('Fréquence des selles', 'Stool frequency', 'عدد مرات التبرز'), [['Normale', 'Normal', 'طبيعي'], ['+1 à 2 / jour', '1–2 more a day', '1-2 زيادة يوميًا'], ['+3 à 4 / jour', '3–4 more a day', '3-4 زيادة يوميًا'], ['+5 ou plus', '5 or more extra', '5 أو أكثر']], isUc),
    sc('mayoBleeding', L('Rectorragies', 'Rectal bleeding', 'نزيف شرجي'), [['Aucune', 'None', 'لا يوجد'], ['Traces, < 50 % des selles', 'Streaks, < half the time', 'آثار'], ['Sang visible, la plupart des selles', 'Obvious blood most times', 'دم واضح'], ['Sang seul', 'Blood alone', 'دم فقط']], isUc),
    sc('mayoGlobal', L('Appréciation du médecin', 'Physician\'s assessment', 'تقييم الطبيب'), [['Normal', 'Normal', 'طبيعي'], ['Léger', 'Mild', 'خفيف'], ['Modéré', 'Moderate', 'متوسط'], ['Sévère', 'Severe', 'شديد']], isUc),
    { key: 'calprotectin', section: 'activity', type: 'number', unit: 'µg/g', min: 0, max: 10000, decimals: 0, label: L('Calprotectine fécale', 'Faecal calprotectin', 'الكالبروتكتين البرازي') },
    { key: 'crp', section: 'activity', type: 'number', unit: 'mg/L', min: 0, max: 400, decimals: 1, label: L('CRP', 'CRP', 'CRP') },
    { key: 'treatment', section: 'treatment', type: 'text', carry: true, maxLength: 300, label: L('Traitement', 'Treatment', 'العلاج') },
    ...conclusionFields(),
  ],
  computed: [
    { key: 'hbi', section: 'activity', label: L('Harvey-Bradshaw', 'Harvey-Bradshaw index', 'مؤشر هارفي-برادشو'), compute: (d) => {
      if (d.disease !== 'CROHN') return null;
      const base = itemsTotal(d, ['hbiWellbeing', 'hbiPain', 'hbiMass']);
      return base == null || !isNum(d.hbiStools) ? null : base + d.hbiStools + (d.hbiComplications ?? []).length;
    } },
    { key: 'mayo', section: 'activity', label: L('Mayo partiel (/9)', 'Partial Mayo (/9)', 'مايو الجزئي (/9)'), compute: (d) => (d.disease === 'UC' ? itemsTotal(d, ['mayoStool', 'mayoBleeding', 'mayoGlobal']) : null) },
    { key: 'activity', section: 'activity', format: 'text', options: ACTIVITY, label: L('Activité', 'Activity', 'النشاط'), compute: (d) => (d.disease === 'CROHN' ? hbiLevel(d.hbi) : mayoLevel(d.mayo)) },
  ],
  flags: [
    { key: 'severe', level: 'danger', label: L('Poussée sévère : hospitalisation à discuter', 'Severe flare: consider admission', 'نوبة شديدة: مناقشة الاستشفاء'), when: (d) => d.activity === 'SEVERE' },
    { key: 'abscess', level: 'danger', label: L('Abcès / fistule : imagerie et avis chirurgical', 'Abscess / fistula: imaging and surgical opinion', 'خراج أو ناسور: تصوير ورأي جراحي'),
      when: (d) => (d.hbiComplications ?? []).some((x: string) => x === 'ABSCESS' || x === 'FISTULA') },
    { key: 'calprotectin', level: 'warning', label: L('Calprotectine élevée : inflammation probable', 'High calprotectin: likely inflammation', 'كالبروتكتين مرتفع: التهاب محتمل'), when: (d) => (d.calprotectin ?? 0) > 250 },
  ],
  charts: [{ field: 'hbi', normal: { max: 4 } }, { field: 'mayo', normal: { max: 1 } }, { field: 'calprotectin', normal: { max: 250 } }],
  summary: ['disease', 'hbi', 'mayo', 'activity', 'calprotectin'],
};

export const GI_RECORD_TYPES: RecordTypeDef[] = [ENDOSCOPY, LIVER_FOLLOWUP, IBD_REVIEW];
