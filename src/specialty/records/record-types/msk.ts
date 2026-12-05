/**
 * Bones and joints (module MSK: rheumatology, orthopaedics, physical medicine):
 * joint assessment with DAS28 / CDAI / SDAI, range of motion, bone density
 * (DXA), and the fracture follow-up (episode + follow-up visits).
 *
 * References (check before relying on them):
 * - DAS28-ESR = 0.56·√TJC28 + 0.28·√SJC28 + 0.70·ln(ESR) + 0.014·GH
 *   DAS28-CRP = 0.56·√TJC28 + 0.28·√SJC28 + 0.36·ln(CRP + 1) + 0.014·GH + 0.96
 *   (GH = patient global health on a 0–100 mm scale, CRP in mg/L).
 *   Activity: < 2.6 remission, ≤ 3.2 low, ≤ 5.1 moderate, > 5.1 high (EULAR).
 * - CDAI = TJC28 + SJC28 + patient global (0–10) + evaluator global (0–10):
 *   ≤ 2.8 remission, ≤ 10 low, ≤ 22 moderate, > 22 high.
 *   SDAI = CDAI + CRP in mg/dL: ≤ 3.3, ≤ 11, ≤ 26, > 26.
 * - WHO densitometry (lowest T-score of spine / femoral neck / total hip):
 *   ≥ -1 normal, between -1 and -2.5 osteopenia, ≤ -2.5 osteoporosis,
 *   severe when there is also a fragility fracture.
 */
import { addDays, daysBetween } from './engine';
import { L, opt, conclusionFields, isNum, round } from './helpers';
import type { EpisodeKindDef, InputField, L3, RecordTypeDef, SelectOption } from './types';

const SIDES: { right: L3; left: L3 } = {
  right: L('Droite', 'Right', 'اليمين'),
  left: L('Gauche', 'Left', 'اليسار'),
};

const S = {
  joints: L('Articulations (DAS28)', 'Joints (DAS28)', 'المفاصل (DAS28)'),
  bio: L('Biologie et évaluations globales', 'Labs and global assessments', 'التحاليل والتقييم العام'),
  scores: L('Activité de la maladie', 'Disease activity', 'نشاط المرض'),
  treatment: L('Traitement', 'Treatment', 'العلاج'),
  motion: L('Amplitudes articulaires (degrés)', 'Range of motion (degrees)', 'مدى الحركة (درجات)'),
  dxa: L('Densitométrie', 'Bone density', 'كثافة العظام'),
  risk: L('Contexte', 'Context', 'السياق'),
  exam: L('Examen', 'Exam', 'الفحص'),
  imaging: L('Radiographie', 'X-ray', 'الأشعة'),
  notes: L('Conclusion', 'Conclusion', 'الخلاصة'),
};

// ─── Disease activity scores ──────────────────────────────────────────────

const count = (d: Record<string, any>, k: 'tender' | 'swollen') => (Array.isArray(d.joints?.[k]) ? d.joints[k].length : null);

export function das28Esr(tjc: number, sjc: number, esr: number, gh: number): number {
  return round(0.56 * Math.sqrt(tjc) + 0.28 * Math.sqrt(sjc) + 0.7 * Math.log(esr) + 0.014 * gh, 2);
}
export function das28Crp(tjc: number, sjc: number, crpMgL: number, gh: number): number {
  return round(0.56 * Math.sqrt(tjc) + 0.28 * Math.sqrt(sjc) + 0.36 * Math.log(crpMgL + 1) + 0.014 * gh + 0.96, 2);
}
export function das28Category(v: number | null): string | null {
  if (!isNum(v)) return null;
  if (v < 2.6) return 'REMISSION';
  if (v <= 3.2) return 'LOW';
  if (v <= 5.1) return 'MODERATE';
  return 'HIGH';
}
export function cdaiCategory(v: number | null): string | null {
  if (!isNum(v)) return null;
  if (v <= 2.8) return 'REMISSION';
  if (v <= 10) return 'LOW';
  if (v <= 22) return 'MODERATE';
  return 'HIGH';
}
export function sdaiCategory(v: number | null): string | null {
  if (!isNum(v)) return null;
  if (v <= 3.3) return 'REMISSION';
  if (v <= 11) return 'LOW';
  if (v <= 26) return 'MODERATE';
  return 'HIGH';
}

const ACTIVITY: SelectOption[] = [
  opt('REMISSION', 'Rémission', 'Remission', 'هدأة'),
  opt('LOW', 'Activité faible', 'Low activity', 'نشاط منخفض'),
  opt('MODERATE', 'Activité modérée', 'Moderate activity', 'نشاط متوسط'),
  opt('HIGH', 'Activité forte', 'High activity', 'نشاط مرتفع'),
];

const VAS10 = { type: 'number' as const, min: 0, max: 10, decimals: 1 };

const JOINT_ASSESSMENT: RecordTypeDef = {
  key: 'JOINT_ASSESSMENT',
  module: 'MSK',
  label: L('Bilan articulaire (DAS28)', 'Joint assessment (DAS28)', 'تقييم المفاصل (DAS28)'),
  sections: { joints: S.joints, bio: S.bio, scores: S.scores, treatment: S.treatment, notes: S.notes },
  fields: [
    { key: 'diagnosis', section: 'joints', type: 'select', carry: true, label: L('Rhumatisme', 'Condition', 'المرض'), options: [
      opt('RA', 'Polyarthrite rhumatoïde', 'Rheumatoid arthritis', 'التهاب المفاصل الروماتويدي'),
      opt('PSA', 'Rhumatisme psoriasique', 'Psoriatic arthritis', 'التهاب المفاصل الصدفي'),
      opt('SLE', 'Lupus', 'Lupus', 'الذئبة'),
      opt('JIA', 'Arthrite juvénile', 'Juvenile arthritis', 'التهاب المفاصل اليفعي'),
      opt('UNDIFF', 'Arthrite indifférenciée', 'Undifferentiated arthritis', 'التهاب مفاصل غير محدد'),
      opt('OTHER', 'Autre', 'Other', 'أخرى'),
    ] },
    { key: 'joints', section: 'joints', type: 'joints', set: 'das28', required: true, label: L('Articulations douloureuses et gonflées', 'Tender and swollen joints', 'المفاصل المؤلمة والمتورمة') },
    { key: 'morningStiffness', section: 'joints', type: 'number', unit: 'min', min: 0, max: 1440, decimals: 0, label: L('Raideur matinale', 'Morning stiffness', 'التيبس الصباحي') },
    { key: 'esr', section: 'bio', type: 'number', unit: 'mm/h', min: 1, max: 150, decimals: 0, label: L('VS', 'ESR', 'سرعة الترسيب') },
    { key: 'crp', section: 'bio', type: 'number', unit: 'mg/L', min: 0, max: 400, decimals: 1, label: L('CRP', 'CRP', 'البروتين التفاعلي C') },
    { key: 'patientGlobal', section: 'bio', ...VAS10, label: L('Appréciation globale du patient (0-10)', 'Patient global assessment (0-10)', 'تقييم المريض العام (0-10)') },
    { key: 'evaluatorGlobal', section: 'bio', ...VAS10, label: L('Appréciation globale du médecin (0-10)', 'Evaluator global assessment (0-10)', 'تقييم الطبيب العام (0-10)') },
    { key: 'treatment', section: 'treatment', type: 'text', carry: true, maxLength: 400, label: L('Traitement de fond', 'Disease-modifying treatment', 'العلاج الأساسي'), hint: L('Méthotrexate 15 mg/sem, biothérapie…', 'Methotrexate 15 mg/wk, biologic…', 'ميثوتريكسات 15 ملغ/أسبوع، علاج بيولوجي…') },
    ...conclusionFields(),
  ],
  computed: [
    { key: 'tjc', section: 'scores', label: L('Articulations douloureuses (/28)', 'Tender joints (/28)', 'المفاصل المؤلمة (/28)'), compute: (d) => count(d, 'tender') },
    { key: 'sjc', section: 'scores', label: L('Articulations gonflées (/28)', 'Swollen joints (/28)', 'المفاصل المتورمة (/28)'), compute: (d) => count(d, 'swollen') },
    { key: 'das28Esr', section: 'scores', decimals: 2, label: L('DAS28-VS', 'DAS28-ESR', 'DAS28-ESR'),
      compute: (d) => (isNum(d.tjc) && isNum(d.sjc) && isNum(d.esr) && isNum(d.patientGlobal) ? das28Esr(d.tjc, d.sjc, d.esr, d.patientGlobal * 10) : null) },
    { key: 'das28EsrLevel', section: 'scores', format: 'text', options: ACTIVITY, label: L('Activité (DAS28-VS)', 'Activity (DAS28-ESR)', 'النشاط (DAS28-ESR)'), compute: (d) => das28Category(d.das28Esr) },
    { key: 'das28Crp', section: 'scores', decimals: 2, label: L('DAS28-CRP', 'DAS28-CRP', 'DAS28-CRP'),
      compute: (d) => (isNum(d.tjc) && isNum(d.sjc) && isNum(d.crp) && isNum(d.patientGlobal) ? das28Crp(d.tjc, d.sjc, d.crp, d.patientGlobal * 10) : null) },
    { key: 'das28CrpLevel', section: 'scores', format: 'text', options: ACTIVITY, label: L('Activité (DAS28-CRP)', 'Activity (DAS28-CRP)', 'النشاط (DAS28-CRP)'), compute: (d) => das28Category(d.das28Crp) },
    { key: 'cdai', section: 'scores', label: L('CDAI', 'CDAI', 'CDAI'),
      compute: (d) => (isNum(d.tjc) && isNum(d.sjc) && isNum(d.patientGlobal) && isNum(d.evaluatorGlobal) ? round(d.tjc + d.sjc + d.patientGlobal + d.evaluatorGlobal, 1) : null) },
    { key: 'cdaiLevel', section: 'scores', format: 'text', options: ACTIVITY, label: L('Activité (CDAI)', 'Activity (CDAI)', 'النشاط (CDAI)'), compute: (d) => cdaiCategory(d.cdai) },
    { key: 'sdai', section: 'scores', label: L('SDAI', 'SDAI', 'SDAI'), compute: (d) => (isNum(d.cdai) && isNum(d.crp) ? round(d.cdai + d.crp / 10, 1) : null) },
    { key: 'sdaiLevel', section: 'scores', format: 'text', options: ACTIVITY, label: L('Activité (SDAI)', 'Activity (SDAI)', 'النشاط (SDAI)'), compute: (d) => sdaiCategory(d.sdai) },
  ],
  flags: [
    { key: 'high', level: 'danger', label: L('Maladie très active : adapter le traitement de fond', 'High disease activity: step up treatment', 'نشاط مرتفع: تعديل العلاج'),
      when: (d) => [d.das28EsrLevel, d.das28CrpLevel, d.cdaiLevel, d.sdaiLevel].includes('HIGH') },
    { key: 'moderate', level: 'warning', label: L('Activité modérée : objectif rémission non atteint', 'Moderate activity: remission target not reached', 'نشاط متوسط: لم يتحقق هدف الهدأة'),
      when: (d) => ![d.das28EsrLevel, d.das28CrpLevel, d.cdaiLevel, d.sdaiLevel].includes('HIGH') && [d.das28EsrLevel, d.das28CrpLevel, d.cdaiLevel, d.sdaiLevel].includes('MODERATE') },
    { key: 'remission', level: 'info', label: L('Rémission', 'Remission', 'هدأة'),
      when: (d) => [d.das28EsrLevel, d.das28CrpLevel, d.cdaiLevel].filter(Boolean).length > 0 && [d.das28EsrLevel, d.das28CrpLevel, d.cdaiLevel].filter(Boolean).every((x) => x === 'REMISSION') },
  ],
  charts: [
    { field: 'das28Esr', normal: { max: 2.6 } },
    { field: 'das28Crp', normal: { max: 2.6 } },
    { field: 'cdai', normal: { max: 2.8 } },
  ],
  summary: ['tjc', 'sjc', 'das28Esr', 'das28Crp', 'cdai'],
  normal: {
    joints: { tender: [], swollen: [] },
    conclusion: L('Pas d\'articulation douloureuse ni gonflée.', 'No tender or swollen joint.', 'لا توجد مفاصل مؤلمة أو متورمة.'),
  },
};

// ─── Range of motion ──────────────────────────────────────────────────────

const DEG = { type: 'number' as const, unit: '°', min: 0, max: 200, decimals: 0 };
const rom = (key: string, label: L3): InputField => ({ key, section: 'motion', type: 'bilateral', sides: SIDES, of: DEG, label });

const RANGE_OF_MOTION: RecordTypeDef = {
  key: 'RANGE_OF_MOTION',
  module: 'MSK',
  label: L('Amplitudes articulaires', 'Range of motion', 'مدى حركة المفاصل'),
  sections: { motion: S.motion, notes: S.notes },
  fields: [
    { key: 'joint', section: 'motion', type: 'select', required: true, label: L('Articulation', 'Joint', 'المفصل'), options: [
      opt('SHOULDER', 'Épaule', 'Shoulder', 'الكتف'),
      opt('ELBOW', 'Coude', 'Elbow', 'المرفق'),
      opt('WRIST', 'Poignet', 'Wrist', 'الرسغ'),
      opt('HIP', 'Hanche', 'Hip', 'الورك'),
      opt('KNEE', 'Genou', 'Knee', 'الركبة'),
      opt('ANKLE', 'Cheville', 'Ankle', 'الكاحل'),
      opt('CERVICAL', 'Rachis cervical', 'Neck', 'العمود الرقبي'),
      opt('LUMBAR', 'Rachis lombaire', 'Lower back', 'العمود القطني'),
    ] },
    rom('flexion', L('Flexion', 'Flexion', 'الثني')),
    rom('extension', L('Extension', 'Extension', 'البسط')),
    rom('abduction', L('Abduction', 'Abduction', 'التبعيد')),
    rom('adduction', L('Adduction', 'Adduction', 'التقريب')),
    rom('internalRotation', L('Rotation interne', 'Internal rotation', 'الدوران الداخلي')),
    rom('externalRotation', L('Rotation externe', 'External rotation', 'الدوران الخارجي')),
    { key: 'pain', section: 'motion', type: 'number', min: 0, max: 10, decimals: 0, label: L('Douleur à la mobilisation (EVA 0-10)', 'Pain on movement (0-10)', 'الألم عند الحركة (0-10)') },
    ...conclusionFields(),
  ],
  charts: [{ field: 'flexion' }, { field: 'extension' }],
  summary: ['joint', 'flexion', 'extension', 'pain'],
};

// ─── Bone density (DXA) ───────────────────────────────────────────────────

const T_SCORE = { type: 'number' as const, min: -7, max: 5, decimals: 1, signed: true };
const T_SITES = ['tSpine', 'tFemoralNeck', 'tTotalHip'] as const;

export function lowestTScore(d: Record<string, any>): number | null {
  const v = T_SITES.map((k) => d[k]).filter(isNum);
  return v.length ? Math.min(...v) : null;
}
export function whoBoneCategory(t: number | null, fragilityFracture = false): string | null {
  if (!isNum(t)) return null;
  if (t <= -2.5) return fragilityFracture ? 'SEVERE' : 'OSTEOPOROSIS';
  if (t < -1) return 'OSTEOPENIA';
  return 'NORMAL';
}

const DXA: RecordTypeDef = {
  key: 'DXA',
  module: 'MSK',
  attachments: true,
  label: L('Ostéodensitométrie', 'Bone density scan (DXA)', 'قياس كثافة العظام'),
  sections: { dxa: S.dxa, notes: S.notes },
  fields: [
    { key: 'tSpine', section: 'dxa', ...T_SCORE, label: L('T-score rachis lombaire (L1-L4)', 'T-score lumbar spine (L1-L4)', 'T-score العمود القطني') },
    { key: 'tFemoralNeck', section: 'dxa', ...T_SCORE, label: L('T-score col fémoral', 'T-score femoral neck', 'T-score عنق الفخذ') },
    { key: 'tTotalHip', section: 'dxa', ...T_SCORE, label: L('T-score hanche totale', 'T-score total hip', 'T-score الورك الكلي') },
    { key: 'zSpine', section: 'dxa', ...T_SCORE, label: L('Z-score rachis', 'Z-score spine', 'Z-score العمود'), hint: L('Enfant, femme non ménopausée, homme < 50 ans', 'Children, premenopausal women, men < 50', 'الأطفال، النساء قبل سن اليأس، الرجال < 50') },
    { key: 'fragilityFracture', section: 'dxa', type: 'boolean', carry: true, label: L('Antécédent de fracture de fragilité', 'Previous fragility fracture', 'كسر هشاشة سابق') },
    { key: 'treatment', section: 'dxa', type: 'text', carry: true, maxLength: 300, label: L('Traitement anti-ostéoporotique', 'Osteoporosis treatment', 'علاج هشاشة العظام') },
    ...conclusionFields(),
  ],
  computed: [
    { key: 'tLowest', section: 'dxa', decimals: 1, signed: true, label: L('T-score le plus bas', 'Lowest T-score', 'أدنى T-score'), compute: (d) => lowestTScore(d) },
    { key: 'category', section: 'dxa', format: 'text', label: L('Classification OMS', 'WHO category', 'تصنيف منظمة الصحة'), options: [
      opt('NORMAL', 'Densité normale', 'Normal density', 'كثافة طبيعية'),
      opt('OSTEOPENIA', 'Ostéopénie', 'Osteopenia', 'قلة العظام'),
      opt('OSTEOPOROSIS', 'Ostéoporose', 'Osteoporosis', 'هشاشة العظام'),
      opt('SEVERE', 'Ostéoporose sévère (fracturaire)', 'Severe osteoporosis (with fracture)', 'هشاشة شديدة مع كسر'),
    ], compute: (d) => whoBoneCategory(lowestTScore(d), d.fragilityFracture === true) },
  ],
  flags: [
    { key: 'osteoporosis', level: 'danger', label: L('Ostéoporose : traitement à discuter', 'Osteoporosis: consider treatment', 'هشاشة العظام: مناقشة العلاج'),
      when: (d) => (d.category === 'OSTEOPOROSIS' || d.category === 'SEVERE') && !d.treatment },
    { key: 'osteopenia', level: 'info', label: L('Ostéopénie : calcium, vitamine D, contrôle à 2 ans', 'Osteopenia: calcium, vitamin D, recheck in 2 years', 'قلة العظام: كالسيوم وفيتامين د ومراقبة بعد سنتين'),
      when: (d) => d.category === 'OSTEOPENIA' },
  ],
  charts: [{ field: 'tSpine', normal: { min: -1 } }, { field: 'tFemoralNeck', normal: { min: -1 } }, { field: 'tTotalHip', normal: { min: -1 } }],
  summary: ['tSpine', 'tFemoralNeck', 'tTotalHip', 'category'],
};

// ─── Fracture follow-up ───────────────────────────────────────────────────

const FRACTURE_SITES: SelectOption[] = [
  opt('CLAVICLE', 'Clavicule', 'Collarbone', 'الترقوة'),
  opt('HUMERUS_PROX', 'Extrémité supérieure de l\'humérus', 'Upper humerus', 'أعلى عظم العضد'),
  opt('HUMERUS', 'Diaphyse humérale', 'Humerus shaft', 'جسم عظم العضد'),
  opt('ELBOW', 'Coude', 'Elbow', 'المرفق'),
  opt('FOREARM', 'Avant-bras', 'Forearm', 'الساعد'),
  opt('DISTAL_RADIUS', 'Poignet (radius distal)', 'Wrist (distal radius)', 'الرسغ (أسفل الكعبرة)'),
  opt('SCAPHOID', 'Scaphoïde', 'Scaphoid', 'العظم الزورقي'),
  opt('HAND', 'Main (métacarpe)', 'Hand (metacarpal)', 'اليد (مشط اليد)'),
  opt('FINGER', 'Doigt', 'Finger', 'الإصبع'),
  opt('SPINE', 'Vertèbre', 'Vertebra', 'فقرة'),
  opt('RIB', 'Côte', 'Rib', 'ضلع'),
  opt('PELVIS', 'Bassin', 'Pelvis', 'الحوض'),
  opt('HIP', 'Col du fémur / hanche', 'Hip (femoral neck)', 'عنق الفخذ'),
  opt('FEMUR', 'Diaphyse fémorale', 'Femur shaft', 'جسم عظم الفخذ'),
  opt('KNEE', 'Genou (plateau tibial, rotule)', 'Knee (tibial plateau, kneecap)', 'الركبة'),
  opt('TIBIA', 'Jambe (tibia)', 'Lower leg (tibia)', 'الساق (الظنبوب)'),
  opt('ANKLE', 'Cheville', 'Ankle', 'الكاحل'),
  opt('FOOT', 'Pied', 'Foot', 'القدم'),
  opt('OTHER', 'Autre', 'Other', 'أخرى'),
];
const FRACTURE_SIDES: SelectOption[] = [
  opt('RIGHT', 'Droite', 'Right', 'اليمين'),
  opt('LEFT', 'Gauche', 'Left', 'اليسار'),
  opt('MIDLINE', 'Médian', 'Midline', 'في الوسط'),
];

const label = (opts: SelectOption[], v: unknown) => opts.find((o) => o.value === v)?.label;

export const FRACTURE_EPISODE: EpisodeKindDef = {
  key: 'FRACTURE',
  module: 'MSK',
  startField: 'injuryDate',
  label: L('Fracture', 'Fracture', 'كسر'),
  fields: [
    { key: 'site', type: 'select', required: true, options: FRACTURE_SITES, label: L('Siège', 'Bone', 'الموضع') },
    { key: 'side', type: 'select', options: FRACTURE_SIDES, label: L('Côté', 'Side', 'الجهة') },
    { key: 'injuryDate', type: 'date', required: true, label: L('Date du traumatisme', 'Date of injury', 'تاريخ الإصابة') },
    { key: 'mechanism', type: 'select', label: L('Mécanisme', 'Cause', 'آلية الإصابة'), options: [
      opt('FALL', 'Chute de sa hauteur', 'Fall from standing', 'سقوط من الوقوف'),
      opt('HIGH_FALL', 'Chute d\'une hauteur', 'Fall from a height', 'سقوط من مكان مرتفع'),
      opt('ROAD', 'Accident de la route', 'Road accident', 'حادث سير'),
      opt('SPORT', 'Sport', 'Sport', 'رياضة'),
      opt('WORK', 'Accident de travail', 'Work accident', 'حادث عمل'),
      opt('LOW_ENERGY', 'Sans traumatisme notable (fragilité)', 'No real trauma (fragility)', 'دون إصابة تذكر (هشاشة)'),
      opt('OTHER', 'Autre', 'Other', 'أخرى'),
    ] },
    { key: 'classification', type: 'text', maxLength: 120, label: L('Classification', 'Classification', 'التصنيف'), hint: L('Garden III, AO 23-A2, Weber B…', 'Garden III, AO 23-A2, Weber B…', 'Garden III، AO 23-A2…') },
    { key: 'open', type: 'boolean', label: L('Fracture ouverte', 'Open fracture', 'كسر مفتوح') },
    { key: 'displaced', type: 'boolean', label: L('Déplacée', 'Displaced', 'منزاح') },
    { key: 'treatment', type: 'select', label: L('Traitement', 'Treatment', 'العلاج'), options: [
      opt('CAST', 'Plâtre / résine', 'Cast', 'جبس'),
      opt('SPLINT', 'Attelle / orthèse', 'Splint / brace', 'جبيرة'),
      opt('SLING', 'Écharpe / immobilisation simple', 'Sling', 'حمالة'),
      opt('ORIF', 'Ostéosynthèse (plaque, vis)', 'Surgery: plate, screws', 'تثبيت جراحي بصفيحة ومسامير'),
      opt('NAIL', 'Enclouage', 'Surgery: nail', 'تثبيت بمسمار نخاعي'),
      opt('PINS', 'Broches', 'Pins', 'أسلاك'),
      opt('EXTERNAL', 'Fixateur externe', 'External fixator', 'مثبت خارجي'),
      opt('ARTHROPLASTY', 'Prothèse', 'Joint replacement', 'مفصل صناعي'),
      opt('NONE', 'Fonctionnel (sans immobilisation)', 'No immobilisation', 'دون تثبيت'),
    ] },
    { key: 'surgeryDate', type: 'date', label: L('Date de l\'intervention', 'Date of surgery', 'تاريخ العملية'), showIf: { field: 'treatment', in: ['ORIF', 'NAIL', 'PINS', 'EXTERNAL', 'ARTHROPLASTY'] } },
    { key: 'immobilisationWeeks', type: 'number', unit: 'sem.', min: 0, max: 26, decimals: 0, label: L('Durée d\'immobilisation prévue', 'Planned immobilisation', 'مدة التثبيت المقررة') },
    { key: 'notes', type: 'text', multiline: true, maxLength: 1000, label: L('Remarques', 'Notes', 'ملاحظات') },
  ],
  computed: [
    { key: 'daysSince', label: L('Jours depuis le traumatisme', 'Days since the injury', 'الأيام منذ الإصابة'),
      compute: (d) => (d.injuryDate ? daysBetween(d.injuryDate, new Date().toISOString().slice(0, 10)) : null) },
    { key: 'immobilisationEnd', format: 'text', label: L('Fin d\'immobilisation prévue', 'Immobilisation ends', 'نهاية التثبيت المقررة'),
      compute: (d) => (d.injuryDate && isNum(d.immobilisationWeeks) && d.immobilisationWeeks > 0 ? addDays(d.surgeryDate || d.injuryDate, d.immobilisationWeeks * 7) : null) },
  ],
  flags: [
    { key: 'open', level: 'danger', label: L('Fracture ouverte : antibioprophylaxie, vaccin antitétanique', 'Open fracture: antibiotics, tetanus', 'كسر مفتوح: مضاد حيوي ولقاح الكزاز'), when: (d) => d.open === true },
    { key: 'fragility', level: 'warning', label: L('Fracture de fragilité : ostéodensitométrie', 'Fragility fracture: bone density scan', 'كسر هشاشة: قياس كثافة العظام'),
      when: (d) => d.mechanism === 'LOW_ENERGY' || (d.mechanism === 'FALL' && ['HIP', 'DISTAL_RADIUS', 'SPINE', 'HUMERUS_PROX', 'PELVIS'].includes(d.site)) },
  ],
  closeStatuses: [
    opt('HEALED', 'Consolidée', 'Healed', 'ملتئم'),
    opt('COMPLICATED', 'Complication / reprise chirurgicale', 'Complication / further surgery', 'مضاعفات أو إعادة جراحة'),
    opt('LOST', 'Perdu de vue', 'Lost to follow-up', 'انقطاع المتابعة'),
  ],
  banner: (d) => {
    const site = label(FRACTURE_SITES, d.site);
    if (!site) return null;
    const side = label(FRACTURE_SIDES, d.side);
    const j = isNum(d.daysSince) ? `J${d.daysSince >= 0 ? '+' : ''}${d.daysSince}` : '';
    const parts = (lang: 'fr' | 'en' | 'ar') => [`${site[lang]}${side && d.side !== 'MIDLINE' ? ` ${side[lang].toLowerCase()}` : ''}`, lang === 'fr' ? j : j.replace('J', lang === 'en' ? 'Day ' : 'اليوم ')].filter(Boolean).join(' · ');
    return { fr: parts('fr'), en: parts('en'), ar: parts('ar') };
  },
};

const FRACTURE_FOLLOWUP: RecordTypeDef = {
  key: 'FRACTURE_FOLLOWUP',
  module: 'MSK',
  episodeKind: 'FRACTURE',
  attachments: true,
  label: L('Contrôle de fracture', 'Fracture check', 'متابعة الكسر'),
  sections: { exam: S.exam, imaging: S.imaging, notes: S.notes },
  fields: [
    { key: 'pain', section: 'exam', type: 'number', min: 0, max: 10, decimals: 0, label: L('Douleur (EVA 0-10)', 'Pain (0-10)', 'الألم (0-10)') },
    { key: 'neurovascular', section: 'exam', type: 'select', label: L('État vasculo-nerveux distal', 'Circulation and nerves', 'الدورة الدموية والأعصاب'), options: [
      opt('NORMAL', 'Normal', 'Normal', 'طبيعي'), opt('ABNORMAL', 'Anormal', 'Abnormal', 'غير طبيعي'),
    ] },
    { key: 'immobilisation', section: 'exam', type: 'select', label: L('Immobilisation', 'Cast / splint', 'التثبيت'), options: [
      opt('OK', 'En place, bien tolérée', 'In place, fine', 'في مكانه وجيد'),
      opt('CHANGED', 'Refaite', 'Redone', 'أعيد'),
      opt('REMOVED', 'Retirée', 'Removed', 'أزيل'),
      opt('NONE', 'Aucune', 'None', 'لا يوجد'),
    ] },
    { key: 'wound', section: 'exam', type: 'select', label: L('Cicatrice / peau', 'Wound / skin', 'الجرح / الجلد'), options: [
      opt('NORMAL', 'Propre', 'Clean', 'نظيف'), opt('INFLAMED', 'Inflammatoire', 'Red, inflamed', 'ملتهب'), opt('DISCHARGE', 'Écoulement', 'Discharge', 'إفرازات'), opt('NA', 'Sans objet', 'Not applicable', 'لا ينطبق'),
    ] },
    { key: 'weightBearing', section: 'exam', type: 'select', label: L('Appui / usage', 'Weight bearing / use', 'الارتكاز / الاستعمال'), options: [
      opt('NONE', 'Interdit', 'None', 'ممنوع'), opt('PARTIAL', 'Partiel', 'Partial', 'جزئي'), opt('FULL', 'Complet', 'Full', 'كامل'),
    ] },
    { key: 'xray', section: 'imaging', type: 'select', label: L('Consolidation', 'Bone healing', 'الالتئام'), options: [
      opt('MAINTAINED', 'Réduction maintenue, pas de cal', 'Position kept, no callus yet', 'الوضع محافظ عليه، لا دشبذ بعد'),
      opt('CALLUS', 'Cal en formation', 'Callus forming', 'دشبذ قيد التكون'),
      opt('HEALED', 'Consolidée', 'Healed', 'ملتئم'),
      opt('DISPLACED', 'Déplacement secondaire', 'Fracture has moved', 'انزياح ثانوي'),
      opt('DELAYED', 'Retard de consolidation', 'Slow healing', 'تأخر الالتئام'),
      opt('NONUNION', 'Pseudarthrose', 'Non-union', 'عدم الالتئام'),
      opt('NOT_DONE', 'Non faite', 'Not done', 'لم تجر'),
    ] },
    { key: 'complications', section: 'imaging', type: 'multi', label: L('Complications', 'Complications', 'المضاعفات'), options: [
      opt('STIFFNESS', 'Raideur', 'Stiffness', 'تيبس'),
      opt('CRPS', 'Algodystrophie (SDRC)', 'CRPS', 'الحثل الودي'),
      opt('DVT', 'Phlébite', 'Blood clot (DVT)', 'جلطة وريدية'),
      opt('INFECTION', 'Infection', 'Infection', 'عدوى'),
      opt('MALUNION', 'Cal vicieux', 'Malunion', 'التئام معيب'),
      opt('HARDWARE', 'Problème de matériel', 'Hardware problem', 'مشكلة في المعدن'),
    ] },
    { key: 'physio', section: 'notes', type: 'boolean', label: L('Rééducation prescrite', 'Physiotherapy prescribed', 'وصف علاج طبيعي') },
    ...conclusionFields(),
  ],
  flags: [
    { key: 'neuro', level: 'danger', label: L('Trouble vasculo-nerveux : réévaluer en urgence', 'Circulation or nerve problem: urgent review', 'مشكلة وعائية أو عصبية: إعادة تقييم عاجلة'), when: (d) => d.neurovascular === 'ABNORMAL' },
    { key: 'displaced', level: 'danger', label: L('Déplacement secondaire', 'Fracture has moved', 'انزياح ثانوي'), when: (d) => d.xray === 'DISPLACED' },
    { key: 'infection', level: 'danger', label: L('Suspicion d\'infection', 'Possible infection', 'احتمال عدوى'), when: (d) => (d.complications ?? []).includes('INFECTION') || d.wound === 'DISCHARGE' },
    { key: 'healing', level: 'warning', label: L('Consolidation lente', 'Slow healing', 'التئام بطيء'), when: (d) => d.xray === 'DELAYED' || d.xray === 'NONUNION' },
    { key: 'dvt', level: 'warning', label: L('Phlébite suspectée : écho-doppler', 'Possible blood clot: Doppler scan', 'احتمال جلطة: دوبلر'), when: (d) => (d.complications ?? []).includes('DVT') },
  ],
  charts: [{ field: 'pain' }],
  summary: ['pain', 'immobilisation', 'xray', 'weightBearing'],
  normal: {
    neurovascular: 'NORMAL',
    immobilisation: 'OK',
    conclusion: L('Évolution favorable.', 'Healing well.', 'تطور جيد.'),
  },
};

export const MSK_RECORD_TYPES: RecordTypeDef[] = [JOINT_ASSESSMENT, FRACTURE_FOLLOWUP, RANGE_OF_MOTION, DXA];
