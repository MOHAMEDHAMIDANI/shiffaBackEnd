/**
 * Dermatology (module SKIN): lesion follow-up (ABCDE), psoriasis (PASI),
 * atopic eczema (SCORAD) and procedures. A body map with photos per lesion
 * comes with the anatomical map widget.
 *
 * Formulas (check before relying on them):
 * - PASI (Fredriksson 1978): Σ region weight × (erythema + induration +
 *   desquamation, each 0–4) × area score (0–6); weights head 0.1, upper
 *   limbs 0.2, trunk 0.3, lower limbs 0.4. 0–72; > 10 = moderate to severe.
 * - SCORAD (European Task Force 1993): A/5 + 7·B/2 + C, A = extent (%),
 *   B = intensity (6 signs, 0–3), C = itch + sleep loss (0–10 each).
 *   < 25 mild, 25–50 moderate, > 50 severe.
 * - DLQI > 10 = very large effect on quality of life.
 */
import { L, opt, conclusionFields, isNum } from './helpers';
import type { InputField, RecordTypeDef } from './types';

const r1 = (n: number) => Math.round(n * 10) / 10;

const PASI_REGIONS = [
  { id: 'head', weight: 0.1, label: L('Tête et cou', 'Head and neck', 'الرأس والرقبة') },
  { id: 'upper', weight: 0.2, label: L('Membres supérieurs', 'Arms', 'الأطراف العلوية') },
  { id: 'trunk', weight: 0.3, label: L('Tronc', 'Trunk', 'الجذع') },
  { id: 'lower', weight: 0.4, label: L('Membres inférieurs', 'Legs', 'الأطراف السفلية') },
] as const;

/** PASI from the 16 region inputs (null until every region has an area score). */
export function pasi(d: Record<string, any>): number | null {
  let total = 0;
  for (const r of PASI_REGIONS) {
    const area = d[`${r.id}Area`];
    if (!isNum(area)) return null;
    const sev = ['Erythema', 'Induration', 'Scaling'].reduce((s, k) => s + (d[`${r.id}${k}`] ?? 0), 0);
    total += r.weight * sev * area;
  }
  return r1(total);
}

export function scorad(d: Record<string, any>): number | null {
  if (!isNum(d.extent)) return null;
  const b = ['erythema', 'edema', 'oozing', 'excoriation', 'lichenification', 'dryness'].reduce((s, k) => s + (d[k] ?? 0), 0);
  const c = (d.itch ?? 0) + (d.sleepLoss ?? 0);
  return r1(d.extent / 5 + (7 * b) / 2 + c);
}

const SITES = [
  opt('SCALP', 'Cuir chevelu', 'Scalp', 'فروة الرأس'),
  opt('FACE', 'Visage', 'Face', 'الوجه'),
  opt('NECK', 'Cou', 'Neck', 'الرقبة'),
  opt('CHEST', 'Thorax', 'Chest', 'الصدر'),
  opt('ABDOMEN', 'Abdomen', 'Abdomen', 'البطن'),
  opt('BACK', 'Dos', 'Back', 'الظهر'),
  opt('BUTTOCKS', 'Fesses', 'Buttocks', 'الأرداف'),
  opt('ARM_R', 'Bras droit', 'Right arm', 'الذراع الأيمن'),
  opt('ARM_L', 'Bras gauche', 'Left arm', 'الذراع الأيسر'),
  opt('HAND_R', 'Main droite', 'Right hand', 'اليد اليمنى'),
  opt('HAND_L', 'Main gauche', 'Left hand', 'اليد اليسرى'),
  opt('LEG_R', 'Jambe droite', 'Right leg', 'الساق اليمنى'),
  opt('LEG_L', 'Jambe gauche', 'Left leg', 'الساق اليسرى'),
  opt('FOOT_R', 'Pied droit', 'Right foot', 'القدم اليمنى'),
  opt('FOOT_L', 'Pied gauche', 'Left foot', 'القدم اليسرى'),
  opt('GENITAL', 'Région génitale', 'Genital area', 'المنطقة التناسلية'),
  opt('NAILS', 'Ongles', 'Nails', 'الأظافر'),
  opt('MUCOSA', 'Muqueuses', 'Mucosa', 'الأغشية المخاطية'),
];

const score = (key: string, section: string, max: number, label: ReturnType<typeof L>): InputField =>
  ({ key, section, type: 'number', min: 0, max, decimals: 0, label });

const S = {
  lesion: L('Lésion', 'Lesion', 'الآفة'),
  abcde: L('Critères ABCDE', 'ABCDE criteria', 'معايير ABCDE'),
  decision: L('Décision', 'Decision', 'القرار'),
  extent: L('Étendue', 'Extent', 'الامتداد'),
  intensity: L('Intensité (0 à 3)', 'Intensity (0 to 3)', 'الشدة (0 إلى 3)'),
  symptoms: L('Symptômes (0 à 10)', 'Symptoms (0 to 10)', 'الأعراض (0 إلى 10)'),
  quality: L('Qualité de vie', 'Quality of life', 'جودة الحياة'),
  procedure: L('Geste', 'Procedure', 'الإجراء'),
  notes: L('Conclusion', 'Conclusion', 'الخلاصة'),
};

// ─── Lesion follow-up ─────────────────────────────────────────────────────

const SKIN_LESION: RecordTypeDef = {
  key: 'SKIN_LESION',
  attachments: true,
  module: 'SKIN',
  label: L('Suivi d\'une lésion', 'Lesion follow-up', 'متابعة آفة جلدية'),
  sections: { lesion: S.lesion, abcde: S.abcde, decision: S.decision, notes: S.notes },
  fields: [
    { key: 'mark', section: 'lesion', type: 'text', maxLength: 20, carry: true, label: L('Repère de la lésion', 'Lesion marker', 'رمز الآفة'),
      hint: L('Ex. L1 : le même repère à chaque contrôle permet de comparer les photos', 'E.g. L1: the same marker at each check lets you compare photos', 'مثلا L1: نفس الرمز في كل فحص لمقارنة الصور') },
    { key: 'location', section: 'lesion', type: 'mapPoint', map: 'body', carry: true, fills: { region: 'site', detail: 'siteDetail' }, label: L('Sur la carte du corps', 'On the body map', 'على خريطة الجسم') },
    { key: 'site', section: 'lesion', type: 'select', required: true, carry: true, options: SITES, label: L('Siège', 'Location', 'الموضع') },
    { key: 'siteDetail', section: 'lesion', type: 'text', maxLength: 120, carry: true, label: L('Précision (repère)', 'Exact spot', 'تحديد الموضع') },
    { key: 'lesionType', section: 'lesion', type: 'select', carry: true, label: L('Type', 'Type', 'النوع'), options: [
      opt('NEVUS', 'Nævus', 'Mole (nevus)', 'شامة'),
      opt('MACULE', 'Macule', 'Macule', 'بقعة'),
      opt('PAPULE', 'Papule', 'Papule', 'حطاطة'),
      opt('NODULE', 'Nodule', 'Nodule', 'عقيدة'),
      opt('PLAQUE', 'Plaque', 'Plaque', 'لويحة'),
      opt('VESICLE', 'Vésicule / bulle', 'Blister', 'حويصلة'),
      opt('PUSTULE', 'Pustule', 'Pustule', 'بثرة'),
      opt('ULCER', 'Ulcération', 'Ulcer', 'قرحة'),
      opt('KERATOSIS', 'Kératose', 'Keratosis', 'تقرن'),
      opt('OTHER', 'Autre', 'Other', 'أخرى'),
    ] },
    { key: 'sizeMm', section: 'lesion', type: 'number', unit: 'mm', min: 0.5, max: 500, decimals: 1, label: L('Plus grand diamètre', 'Largest diameter', 'القطر الأكبر') },
    { key: 'abcde', section: 'abcde', type: 'multi', label: L('Critères présents', 'Criteria present', 'المعايير الموجودة'), options: [
      opt('A', 'A — Asymétrie', 'A — Asymmetry', 'A — عدم التناظر'),
      opt('B', 'B — Bords irréguliers', 'B — Irregular border', 'B — حواف غير منتظمة'),
      opt('C', 'C — Couleur inhomogène', 'C — Uneven colour', 'C — لون غير متجانس'),
      opt('D', 'D — Diamètre > 6 mm', 'D — Diameter > 6 mm', 'D — قطر > 6 مم'),
      opt('E', 'E — Évolution', 'E — Evolving', 'E — تطور'),
    ] },
    { key: 'dermoscopy', section: 'abcde', type: 'text', multiline: true, maxLength: 600, label: L('Dermoscopie', 'Dermoscopy', 'تنظير الجلد') },
    { key: 'suspicion', section: 'decision', type: 'select', label: L('Impression', 'Impression', 'الانطباع'), options: [
      opt('BENIGN', 'Bénigne', 'Benign', 'حميدة'),
      opt('UNCERTAIN', 'Incertaine', 'Uncertain', 'غير مؤكدة'),
      opt('SUSPICIOUS', 'Suspecte (mélanome / carcinome)', 'Suspicious (melanoma / carcinoma)', 'مشبوهة'),
    ] },
    { key: 'action', section: 'decision', type: 'select', label: L('Conduite', 'Action', 'الإجراء'), options: [
      opt('MONITOR', 'Surveillance', 'Monitor', 'مراقبة'),
      opt('PHOTO', 'Surveillance photographique', 'Photo follow-up', 'مراقبة بالصور'),
      opt('BIOPSY', 'Biopsie', 'Biopsy', 'خزعة'),
      opt('EXCISION', 'Exérèse', 'Excision', 'استئصال'),
      opt('TREATMENT', 'Traitement local', 'Local treatment', 'علاج موضعي'),
    ] },
    ...conclusionFields(),
  ],
  computed: [
    { key: 'abcdeCount', section: 'abcde', label: L('Nombre de critères', 'Criteria count', 'عدد المعايير'), compute: (d) => (Array.isArray(d.abcde) ? d.abcde.length : null) },
  ],
  flags: [
    { key: 'suspicious', level: 'danger', label: L('Lésion suspecte', 'Suspicious lesion', 'آفة مشبوهة'), when: (d) => d.suspicion === 'SUSPICIOUS' },
    { key: 'evolving', level: 'danger', label: L('Lésion qui évolue (E)', 'Evolving lesion (E)', 'آفة متطورة'), when: (d) => (d.abcde ?? []).includes('E') },
    { key: 'abcde', level: 'warning', label: L('Au moins 2 critères ABCDE', 'At least 2 ABCDE criteria', 'معياران على الأقل'), when: (d) => (d.abcdeCount ?? 0) >= 2 },
  ],
  charts: [{ field: 'sizeMm' }],
  summary: ['mark', 'site', 'sizeMm', 'abcde', 'suspicion', 'action'],
};

// ─── Psoriasis (PASI) ─────────────────────────────────────────────────────

const PSORIASIS_PASI: RecordTypeDef = {
  key: 'PSORIASIS_PASI',
  attachments: true,
  module: 'SKIN',
  label: L('Psoriasis (PASI)', 'Psoriasis (PASI)', 'الصدفية (PASI)'),
  sections: {
    ...Object.fromEntries(PASI_REGIONS.map((r) => [r.id, r.label])),
    quality: S.quality,
    notes: S.notes,
  },
  fields: [
    ...PASI_REGIONS.flatMap((r) => [
      score(`${r.id}Erythema`, r.id, 4, L('Érythème (0–4)', 'Redness (0–4)', 'الاحمرار (0–4)')),
      score(`${r.id}Induration`, r.id, 4, L('Infiltration (0–4)', 'Thickness (0–4)', 'السماكة (0–4)')),
      score(`${r.id}Scaling`, r.id, 4, L('Desquamation (0–4)', 'Scaling (0–4)', 'التقشر (0–4)')),
      { key: `${r.id}Area`, section: r.id, type: 'select' as const, label: L('Surface atteinte', 'Area affected', 'المساحة المصابة'), options: [
        opt('0', '0 %', '0%', '0%'), opt('1', '< 10 %', '< 10%', '< 10%'), opt('2', '10–29 %', '10–29%', '10–29%'), opt('3', '30–49 %', '30–49%', '30–49%'),
        opt('4', '50–69 %', '50–69%', '50–69%'), opt('5', '70–89 %', '70–89%', '70–89%'), opt('6', '90–100 %', '90–100%', '90–100%'),
      ] },
    ]),
    score('dlqi', 'quality', 30, L('DLQI (0–30)', 'DLQI (0–30)', 'DLQI (0–30)')),
    { key: 'treatment', section: 'notes', type: 'text', maxLength: 300, carry: true, label: L('Traitement en cours', 'Current treatment', 'العلاج الحالي') },
    ...conclusionFields(),
  ],
  computed: [
    // area options are stored as text codes ('0'..'6')
    { key: 'pasi', section: 'quality', label: L('Score PASI', 'PASI score', 'مؤشر PASI'),
      compute: (d) => pasi(Object.fromEntries(Object.entries(d).map(([k, v]) => [k, k.endsWith('Area') && v != null ? Number(v) : v]))) },
  ],
  flags: [
    { key: 'severe', level: 'warning', label: L('Psoriasis modéré à sévère (PASI > 10)', 'Moderate to severe psoriasis (PASI > 10)', 'صدفية متوسطة إلى شديدة'), when: (d) => (d.pasi ?? 0) > 10 },
    { key: 'dlqi', level: 'warning', label: L('Retentissement important (DLQI > 10)', 'Large effect on life (DLQI > 10)', 'تأثير كبير على الحياة'), when: (d) => (d.dlqi ?? 0) > 10 },
  ],
  charts: [{ field: 'pasi', normal: { max: 10 } }, { field: 'dlqi', normal: { max: 10 } }],
  summary: ['pasi', 'dlqi', 'treatment'],
};

// ─── Atopic eczema (SCORAD) ───────────────────────────────────────────────

const ECZEMA_SCORAD: RecordTypeDef = {
  key: 'ECZEMA_SCORAD',
  attachments: true,
  module: 'SKIN',
  label: L('Eczéma atopique (SCORAD)', 'Atopic eczema (SCORAD)', 'الإكزيما التأتبية (SCORAD)'),
  sections: { extent: S.extent, intensity: S.intensity, symptoms: S.symptoms, notes: S.notes },
  fields: [
    { key: 'extent', section: 'extent', type: 'number', unit: '%', min: 0, max: 100, decimals: 0, required: true, label: L('Surface atteinte', 'Body surface affected', 'المساحة المصابة') },
    score('erythema', 'intensity', 3, L('Érythème', 'Redness', 'الاحمرار')),
    score('edema', 'intensity', 3, L('Œdème / papules', 'Swelling / papules', 'الوذمة / الحطاطات')),
    score('oozing', 'intensity', 3, L('Suintement / croûtes', 'Oozing / crusts', 'النز / القشور')),
    score('excoriation', 'intensity', 3, L('Excoriations', 'Scratch marks', 'آثار الحك')),
    score('lichenification', 'intensity', 3, L('Lichénification', 'Skin thickening', 'تثخن الجلد')),
    score('dryness', 'intensity', 3, L('Sécheresse', 'Dryness', 'الجفاف')),
    score('itch', 'symptoms', 10, L('Prurit', 'Itch', 'الحكة')),
    score('sleepLoss', 'symptoms', 10, L('Troubles du sommeil', 'Sleep loss', 'اضطراب النوم')),
    { key: 'treatment', section: 'notes', type: 'text', maxLength: 300, carry: true, label: L('Traitement en cours', 'Current treatment', 'العلاج الحالي') },
    ...conclusionFields(),
  ],
  computed: [
    { key: 'scorad', section: 'symptoms', label: L('SCORAD', 'SCORAD', 'SCORAD'), compute: (d) => scorad(d) },
    { key: 'severity', section: 'symptoms', format: 'text', label: L('Sévérité', 'Severity', 'الشدة'),
      options: [opt('MILD', 'Légère (< 25)', 'Mild (< 25)', 'خفيفة'), opt('MODERATE', 'Modérée (25–50)', 'Moderate (25–50)', 'متوسطة'), opt('SEVERE', 'Sévère (> 50)', 'Severe (> 50)', 'شديدة')],
      compute: (d) => (!isNum(d.scorad) ? null : d.scorad < 25 ? 'MILD' : d.scorad <= 50 ? 'MODERATE' : 'SEVERE') },
  ],
  flags: [
    { key: 'severe', level: 'warning', label: L('Eczéma sévère (SCORAD > 50)', 'Severe eczema (SCORAD > 50)', 'إكزيما شديدة'), when: (d) => d.severity === 'SEVERE' },
    { key: 'oozing', level: 'info', label: L('Suintement : penser à la surinfection', 'Oozing: think of infection', 'النز: احتمال عدوى'), when: (d) => (d.oozing ?? 0) >= 2 },
  ],
  charts: [{ field: 'scorad', normal: { max: 25 } }, { field: 'itch' }],
  summary: ['scorad', 'severity', 'extent', 'itch', 'treatment'],
};

// ─── Procedures ───────────────────────────────────────────────────────────

const SKIN_PROCEDURE: RecordTypeDef = {
  key: 'SKIN_PROCEDURE',
  attachments: true,
  module: 'SKIN',
  label: L('Acte dermatologique', 'Skin procedure', 'إجراء جلدي'),
  sections: { procedure: S.procedure, notes: S.notes },
  fields: [
    { key: 'procedure', section: 'procedure', type: 'select', required: true, label: L('Acte', 'Procedure', 'الإجراء'), options: [
      opt('CRYO', 'Cryothérapie', 'Cryotherapy', 'العلاج بالتبريد'),
      opt('BIOPSY', 'Biopsie', 'Biopsy', 'خزعة'),
      opt('EXCISION', 'Exérèse', 'Excision', 'استئصال'),
      opt('ELECTRO', 'Électrocoagulation', 'Electrocautery', 'الكي الكهربائي'),
      opt('LASER', 'Laser', 'Laser', 'ليزر'),
      opt('PEEL', 'Peeling', 'Chemical peel', 'تقشير كيميائي'),
      opt('INJECTION', 'Injection', 'Injection', 'حقن'),
      opt('PHOTOTHERAPY', 'Photothérapie', 'Phototherapy', 'العلاج الضوئي'),
    ] },
    { key: 'site', section: 'procedure', type: 'select', options: SITES, label: L('Siège', 'Location', 'الموضع') },
    { key: 'details', section: 'procedure', type: 'text', multiline: true, maxLength: 800, label: L('Détails', 'Details', 'التفاصيل') },
    { key: 'histology', section: 'notes', type: 'text', multiline: true, maxLength: 1000, label: L('Résultat histologique', 'Pathology result', 'نتيجة التشريح المرضي') },
    { key: 'margins', section: 'notes', type: 'select', label: L('Marges', 'Margins', 'الحواف'), showIf: { field: 'procedure', in: ['EXCISION'] }, options: [
      opt('CLEAR', 'Saines', 'Clear', 'سليمة'), opt('INVOLVED', 'Atteintes', 'Involved', 'مصابة'), opt('PENDING', 'En attente', 'Pending', 'قيد الانتظار'),
    ] },
    { key: 'plan', section: 'notes', type: 'text', multiline: true, maxLength: 1000, label: L('Conduite à tenir', 'Plan', 'الخطة') },
  ],
  flags: [
    { key: 'margins', level: 'danger', label: L('Marges atteintes : reprise à discuter', 'Involved margins: re-excision to discuss', 'حواف مصابة: مناقشة إعادة الاستئصال'), when: (d) => d.margins === 'INVOLVED' },
    { key: 'histology_due', level: 'info', label: L('Histologie en attente', 'Pathology pending', 'التشريح المرضي قيد الانتظار'), when: (d) => ['BIOPSY', 'EXCISION'].includes(d.procedure) && !d.histology },
  ],
  summary: ['procedure', 'site', 'histology'],
};

export const DERMATOLOGY_RECORD_TYPES: RecordTypeDef[] = [SKIN_LESION, PSORIASIS_PASI, ECZEMA_SCORAD, SKIN_PROCEDURE];
