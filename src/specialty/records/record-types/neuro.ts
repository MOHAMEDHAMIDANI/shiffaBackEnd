/**
 * Nervous system (module NEURO: neurology, neurosurgery, and the GP / internal
 * medicine for the scales): structured neurological exam, Glasgow coma scale,
 * NIHSS, cognitive tests (MMSE / MoCA), EDSS (multiple sclerosis), epilepsy
 * and headache reviews.
 *
 * References (check before relying on them):
 * - GCS = eyes (1–4) + verbal (1–5) + motor (1–6): 13–15 mild, 9–12
 *   moderate, ≤ 8 severe (airway at risk).
 * - NIHSS, 15 items, 0–42: 0 no deficit, 1–4 minor, 5–15 moderate, 16–20
 *   moderate to severe, 21–42 severe stroke.
 * - MMSE /30: ≥ 24 normal, 18–23 mild, 10–17 moderate, < 10 severe.
 *   MoCA /30, + 1 point when schooling ≤ 12 years: ≥ 26 normal.
 * - EDSS 0–10 in half steps (no 0.5); ≥ 6 = needs a walking aid.
 * - Medication overuse headache: acute treatment on ≥ 10 days a month
 *   (triptans, combinations) or ≥ 15 (simple painkillers); chronic migraine =
 *   headache on ≥ 15 days a month.
 */
import { L, opt, conclusionFields, isNum, scaleItem, itemsTotal } from './helpers';
import type { InputField, L3, RecordTypeDef, SelectOption } from './types';

const SIDES: { right: L3; left: L3 } = { right: L('Droite', 'Right', 'اليمين'), left: L('Gauche', 'Left', 'اليسار') };

const S = {
  mental: L('Conscience et fonctions supérieures', 'Consciousness and higher functions', 'الوعي والوظائف العليا'),
  motor: L('Motricité', 'Motor', 'الحركة'),
  reflexes: L('Réflexes', 'Reflexes', 'المنعكسات'),
  other: L('Sensibilité, coordination, marche', 'Sensation, coordination, gait', 'الحس والتناسق والمشي'),
  gcs: L('Score de Glasgow', 'Glasgow coma scale', 'مقياس غلاسكو'),
  nihss: L('Items NIHSS', 'NIHSS items', 'بنود NIHSS'),
  test: L('Test', 'Test', 'الاختبار'),
  ms: L('Sclérose en plaques', 'Multiple sclerosis', 'التصلب المتعدد'),
  seizures: L('Crises depuis la dernière consultation', 'Seizures since the last visit', 'النوبات منذ آخر زيارة'),
  headache: L('Céphalées (dernier mois)', 'Headaches (last month)', 'الصداع (الشهر الماضي)'),
  treatment: L('Traitement', 'Treatment', 'العلاج'),
  result: L('Résultat', 'Result', 'النتيجة'),
  notes: L('Conclusion', 'Conclusion', 'الخلاصة'),
};

const scored = (labels: Array<[string, string, string]>, start = 0): SelectOption[] =>
  labels.map(([fr, en, ar], i) => opt(String(i + start), `${i + start} · ${fr}`, `${i + start} · ${en}`, `${i + start} · ${ar}`));

// ─── Neurological exam ────────────────────────────────────────────────────

const MRC = { type: 'number' as const, min: 0, max: 5, decimals: 0, unit: '/5' };
const bi = (key: string, section: string, label: L3, of: any): InputField => ({ key, section, type: 'bilateral', sides: SIDES, of, label });

const NEURO_EXAM: RecordTypeDef = {
  key: 'NEURO_EXAM',
  module: 'NEURO',
  label: L('Examen neurologique', 'Neurological exam', 'الفحص العصبي'),
  sections: { mental: S.mental, motor: S.motor, reflexes: S.reflexes, other: S.other, notes: S.notes },
  fields: [
    { key: 'consciousness', section: 'mental', type: 'select', label: L('Vigilance', 'Alertness', 'اليقظة'), options: [
      opt('ALERT', 'Vigilant', 'Alert', 'يقظ'), opt('DROWSY', 'Somnolent', 'Drowsy', 'نعسان'), opt('STUPOR', 'Stuporeux', 'Stuporous', 'ذهول'), opt('COMA', 'Coma', 'Coma', 'غيبوبة'),
    ] },
    { key: 'orientation', section: 'mental', type: 'select', label: L('Orientation', 'Orientation', 'التوجه'), options: [
      opt('ORIENTED', 'Orienté', 'Oriented', 'متوجه'), opt('PARTIAL', 'Partiellement désorienté', 'Partly disoriented', 'مشوش جزئيًا'), opt('DISORIENTED', 'Désorienté', 'Disoriented', 'مشوش'),
    ] },
    { key: 'speech', section: 'mental', type: 'select', label: L('Langage', 'Speech', 'الكلام'), options: [
      opt('NORMAL', 'Normal', 'Normal', 'طبيعي'), opt('APHASIA', 'Aphasie', 'Aphasia', 'حبسة'), opt('DYSARTHRIA', 'Dysarthrie', 'Slurred speech', 'عسر التلفظ'),
    ] },
    { key: 'cranialNerves', section: 'mental', type: 'select', label: L('Nerfs crâniens', 'Cranial nerves', 'الأعصاب القحفية'), options: [
      opt('NORMAL', 'Normaux', 'Normal', 'طبيعية'), opt('ABNORMAL', 'Atteinte', 'Abnormal', 'غير طبيعية'),
    ] },
    { key: 'cranialDetail', section: 'mental', type: 'text', maxLength: 200, label: L('Précisions (nerfs crâniens)', 'Details (cranial nerves)', 'تفاصيل'), showIf: { field: 'cranialNerves', in: ['ABNORMAL'] } },
    bi('strengthArm', 'motor', L('Force membre supérieur (MRC)', 'Arm strength (MRC)', 'قوة الطرف العلوي'), MRC),
    bi('strengthLeg', 'motor', L('Force membre inférieur (MRC)', 'Leg strength (MRC)', 'قوة الطرف السفلي'), MRC),
    bi('tone', 'motor', L('Tonus', 'Tone', 'التوتر العضلي'), { type: 'select', options: [
      opt('NORMAL', 'Normal', 'Normal', 'طبيعي'), opt('SPASTIC', 'Spasticité', 'Spastic', 'تشنجي'), opt('RIGID', 'Rigidité', 'Rigid', 'صمل'), opt('LOW', 'Hypotonie', 'Low', 'منخفض'),
    ] }),
    bi('reflexes', 'reflexes', L('Réflexes ostéotendineux', 'Tendon reflexes', 'المنعكسات الوترية'), { type: 'select', options: [
      opt('ABSENT', 'Abolis', 'Absent', 'غائبة'), opt('REDUCED', 'Diminués', 'Reduced', 'ضعيفة'), opt('NORMAL', 'Normaux', 'Normal', 'طبيعية'), opt('BRISK', 'Vifs', 'Brisk', 'نشطة'), opt('CLONUS', 'Polycinétiques / clonus', 'Clonus', 'رمع'),
    ] }),
    bi('plantar', 'reflexes', L('Réflexe cutané plantaire', 'Plantar response', 'المنعكس الأخمصي'), { type: 'select', options: [
      opt('FLEXOR', 'En flexion', 'Flexor', 'انثناء'), opt('EXTENSOR', 'Babinski (extension)', 'Extensor (Babinski)', 'بابنسكي'), opt('EQUIVOCAL', 'Indifférent', 'Equivocal', 'غير محدد'),
    ] }),
    { key: 'sensation', section: 'other', type: 'select', label: L('Sensibilité', 'Sensation', 'الحس'), options: [
      opt('NORMAL', 'Normale', 'Normal', 'طبيعي'), opt('ABNORMAL', 'Troubles sensitifs', 'Abnormal', 'اضطراب حسي'),
    ] },
    { key: 'coordination', section: 'other', type: 'select', label: L('Coordination', 'Coordination', 'التناسق'), options: [
      opt('NORMAL', 'Normale', 'Normal', 'طبيعي'), opt('ATAXIA', 'Syndrome cérébelleux', 'Ataxia', 'رنح'),
    ] },
    { key: 'gait', section: 'other', type: 'select', label: L('Marche', 'Gait', 'المشي'), options: [
      opt('NORMAL', 'Normale', 'Normal', 'طبيعي'),
      opt('SPASTIC', 'Spastique', 'Spastic', 'تشنجي'),
      opt('ATAXIC', 'Ataxique', 'Ataxic', 'رنحي'),
      opt('PARKINSONIAN', 'Parkinsonienne', 'Parkinsonian', 'باركنسوني'),
      opt('STEPPAGE', 'Steppage', 'Foot drop', 'تدلي القدم'),
      opt('ANTALGIC', 'Antalgique', 'Limping (pain)', 'عرج ألمي'),
      opt('UNABLE', 'Impossible', 'Unable to walk', 'لا يستطيع المشي'),
    ] },
    { key: 'meningeal', section: 'other', type: 'select', label: L('Syndrome méningé', 'Meningeal signs', 'العلامات السحائية'), options: [
      opt('ABSENT', 'Absent', 'Absent', 'غائبة'), opt('PRESENT', 'Présent', 'Present', 'موجودة'),
    ] },
    ...conclusionFields(),
  ],
  flags: [
    { key: 'meningeal', level: 'danger', label: L('Syndrome méningé', 'Meningeal signs', 'علامات سحائية'), when: (d) => d.meningeal === 'PRESENT' },
    { key: 'consciousness', level: 'danger', label: L('Trouble de la vigilance', 'Reduced alertness', 'انخفاض اليقظة'), when: (d) => ['DROWSY', 'STUPOR', 'COMA'].includes(d.consciousness) },
    { key: 'babinski', level: 'warning', label: L('Signe de Babinski : atteinte pyramidale', 'Extensor plantar: upper motor neuron sign', 'علامة بابنسكي: إصابة هرمية'), when: (d) => d.plantar?.right === 'EXTENSOR' || d.plantar?.left === 'EXTENSOR' },
    { key: 'deficit', level: 'warning', label: L('Déficit moteur asymétrique', 'One-sided weakness', 'ضعف حركي في جهة واحدة'),
      when: (d) => ['strengthArm', 'strengthLeg'].some((k) => isNum(d[k]?.right) && isNum(d[k]?.left) && d[k].right !== d[k].left) },
  ],
  summary: ['consciousness', 'strengthArm', 'strengthLeg', 'plantar'],
  normal: {
    consciousness: 'ALERT',
    orientation: 'ORIENTED',
    strengthArm: { right: 5, left: 5 },
    strengthLeg: { right: 5, left: 5 },
    tone: { right: 'NORMAL', left: 'NORMAL' },
    reflexes: { right: 'NORMAL', left: 'NORMAL' },
    plantar: { right: 'FLEXOR', left: 'FLEXOR' },
    meningeal: 'ABSENT',
    conclusion: L('Examen neurologique normal.', 'Normal neurological exam.', 'فحص عصبي طبيعي.'),
  },
};

// ─── Glasgow coma scale ───────────────────────────────────────────────────

const GCS_ITEMS = [
  scaleItem('eyes', 'gcs', L('Ouverture des yeux (Y)', 'Eye opening (E)', 'فتح العينين'), scored([
    ['Aucune', 'None', 'لا يوجد'], ['À la douleur', 'To pain', 'للألم'], ['Au bruit / à la demande', 'To sound', 'للصوت'], ['Spontanée', 'Spontaneous', 'تلقائي'],
  ], 1)),
  scaleItem('verbal', 'gcs', L('Réponse verbale (V)', 'Verbal response (V)', 'الاستجابة اللفظية'), scored([
    ['Aucune', 'None', 'لا يوجد'], ['Sons incompréhensibles', 'Sounds only', 'أصوات غير مفهومة'], ['Mots inappropriés', 'Inappropriate words', 'كلمات غير مناسبة'], ['Confuse', 'Confused', 'مشوش'], ['Orientée', 'Oriented', 'متوجه'],
  ], 1)),
  scaleItem('motor', 'gcs', L('Réponse motrice (M)', 'Motor response (M)', 'الاستجابة الحركية'), scored([
    ['Aucune', 'None', 'لا يوجد'], ['Extension (décérébration)', 'Extension', 'بسط'], ['Flexion anormale (décortication)', 'Abnormal flexion', 'انثناء غير طبيعي'], ['Évitement', 'Withdraws from pain', 'انسحاب من الألم'], ['Orientée (localise)', 'Localises pain', 'يحدد مكان الألم'], ['Obéit aux ordres', 'Obeys commands', 'يطيع الأوامر'],
  ], 1)),
];

const GCS: RecordTypeDef = {
  key: 'GCS',
  module: 'NEURO',
  label: L('Score de Glasgow', 'Glasgow coma scale', 'مقياس غلاسكو'),
  sections: { gcs: S.gcs, result: S.result, notes: S.notes },
  fields: [
    ...GCS_ITEMS,
    bi('pupils', 'result', L('Pupilles', 'Pupils', 'الحدقتان'), { type: 'select', options: [
      opt('REACTIVE', 'Réactive', 'Reactive', 'متفاعلة'), opt('SLUGGISH', 'Peu réactive', 'Sluggish', 'بطيئة'), opt('FIXED', 'Aréactive', 'Fixed', 'ثابتة'),
    ] }),
    ...conclusionFields(),
  ],
  computed: [
    { key: 'gcs', section: 'result', label: L('Glasgow (/15)', 'GCS (/15)', 'غلاسكو (/15)'), compute: (d) => itemsTotal(d, ['eyes', 'verbal', 'motor']) },
    { key: 'severity', section: 'result', format: 'text', label: L('Gravité', 'Severity', 'الخطورة'), options: [
      opt('MILD', 'Légère (13-15)', 'Mild (13-15)', 'خفيفة'), opt('MODERATE', 'Modérée (9-12)', 'Moderate (9-12)', 'متوسطة'), opt('SEVERE', 'Grave (≤ 8)', 'Severe (≤ 8)', 'شديدة'),
    ], compute: (d) => (!isNum(d.gcs) ? null : d.gcs >= 13 ? 'MILD' : d.gcs >= 9 ? 'MODERATE' : 'SEVERE') },
  ],
  flags: [
    { key: 'airway', level: 'danger', label: L('Glasgow ≤ 8 : protection des voies aériennes', 'GCS ≤ 8: protect the airway', 'غلاسكو ≤ 8: حماية مجرى الهواء'), when: (d) => isNum(d.gcs) && d.gcs <= 8 },
    { key: 'pupil', level: 'danger', label: L('Pupille aréactive', 'Fixed pupil', 'حدقة ثابتة'), when: (d) => d.pupils?.right === 'FIXED' || d.pupils?.left === 'FIXED' },
  ],
  charts: [{ field: 'gcs', normal: { min: 15 } }],
  summary: ['gcs', 'eyes', 'verbal', 'motor'],
};

// ─── NIHSS ────────────────────────────────────────────────────────────────

const limb = (key: string, label: L3) => scaleItem(key, 'nihss', label, scored([
  ['Pas de chute', 'No drift', 'لا سقوط'], ['Chute lente', 'Drift', 'سقوط بطيء'], ['Effort contre la pesanteur', 'Some effort against gravity', 'جهد ضد الجاذبية'], ['Aucun effort contre la pesanteur', 'No effort against gravity', 'لا جهد ضد الجاذبية'], ['Aucun mouvement', 'No movement', 'لا حركة'],
]));

const NIHSS_ITEMS = [
  scaleItem('n1a', 'nihss', L('1a. Vigilance', '1a. Level of consciousness', '1a. مستوى الوعي'), scored([
    ['Vigilant', 'Alert', 'يقظ'], ['Somnolent, réveillable', 'Drowsy, rousable', 'نعسان يستيقظ'], ['Stimulation répétée nécessaire', 'Needs repeated stimulation', 'يحتاج تنبيهًا متكررًا'], ['Coma, réponses réflexes', 'Coma, reflex responses only', 'غيبوبة'],
  ])),
  scaleItem('n1b', 'nihss', L('1b. Questions (mois, âge)', '1b. Questions (month, age)', '1b. الأسئلة (الشهر، العمر)'), scored([
    ['Deux bonnes réponses', 'Both right', 'إجابتان صحيحتان'], ['Une bonne réponse', 'One right', 'إجابة صحيحة واحدة'], ['Aucune', 'Neither', 'لا شيء'],
  ])),
  scaleItem('n1c', 'nihss', L('1c. Ordres (yeux, main)', '1c. Commands (eyes, hand)', '1c. الأوامر (العينان، اليد)'), scored([
    ['Deux ordres exécutés', 'Both done', 'نفذ الأمرين'], ['Un ordre', 'One done', 'نفذ أمرًا واحدًا'], ['Aucun', 'Neither', 'لا شيء'],
  ])),
  scaleItem('n2', 'nihss', L('2. Oculomotricité', '2. Gaze', '2. حركة العينين'), scored([
    ['Normale', 'Normal', 'طبيعية'], ['Paralysie partielle', 'Partial gaze palsy', 'شلل جزئي'], ['Déviation forcée', 'Forced deviation', 'انحراف قسري'],
  ])),
  scaleItem('n3', 'nihss', L('3. Champ visuel', '3. Visual fields', '3. الساحة البصرية'), scored([
    ['Normal', 'No loss', 'طبيعية'], ['Hémianopsie partielle', 'Partial hemianopia', 'عمى شقي جزئي'], ['Hémianopsie complète', 'Complete hemianopia', 'عمى شقي كامل'], ['Cécité bilatérale', 'Bilateral blindness', 'عمى ثنائي'],
  ])),
  scaleItem('n4', 'nihss', L('4. Paralysie faciale', '4. Facial palsy', '4. شلل الوجه'), scored([
    ['Normale', 'Normal', 'طبيعي'], ['Mineure', 'Minor', 'بسيط'], ['Partielle', 'Partial', 'جزئي'], ['Complète', 'Complete', 'كامل'],
  ])),
  limb('n5a', L('5a. Membre supérieur gauche', '5a. Left arm', '5a. الذراع اليسرى')),
  limb('n5b', L('5b. Membre supérieur droit', '5b. Right arm', '5b. الذراع اليمنى')),
  limb('n6a', L('6a. Membre inférieur gauche', '6a. Left leg', '6a. الساق اليسرى')),
  limb('n6b', L('6b. Membre inférieur droit', '6b. Right leg', '6b. الساق اليمنى')),
  scaleItem('n7', 'nihss', L('7. Ataxie', '7. Limb ataxia', '7. الرنح'), scored([
    ['Absente', 'Absent', 'غائب'], ['Un membre', 'One limb', 'طرف واحد'], ['Deux membres', 'Two limbs', 'طرفان'],
  ])),
  scaleItem('n8', 'nihss', L('8. Sensibilité', '8. Sensation', '8. الحس'), scored([
    ['Normale', 'Normal', 'طبيعي'], ['Hypoesthésie légère à modérée', 'Mild to moderate loss', 'نقص خفيف إلى متوسط'], ['Anesthésie sévère ou totale', 'Severe or total loss', 'فقدان شديد أو كامل'],
  ])),
  scaleItem('n9', 'nihss', L('9. Langage', '9. Language', '9. اللغة'), scored([
    ['Normal', 'No aphasia', 'طبيعية'], ['Aphasie légère à modérée', 'Mild to moderate aphasia', 'حبسة خفيفة إلى متوسطة'], ['Aphasie sévère', 'Severe aphasia', 'حبسة شديدة'], ['Mutisme, aphasie globale', 'Mute, global aphasia', 'بكم، حبسة شاملة'],
  ])),
  scaleItem('n10', 'nihss', L('10. Dysarthrie', '10. Dysarthria', '10. عسر التلفظ'), scored([
    ['Normale', 'Normal', 'طبيعي'], ['Légère à modérée', 'Mild to moderate', 'خفيف إلى متوسط'], ['Sévère', 'Severe', 'شديد'],
  ])),
  scaleItem('n11', 'nihss', L('11. Extinction, négligence', '11. Extinction, inattention', '11. الإهمال'), scored([
    ['Absente', 'None', 'لا يوجد'], ['Une modalité', 'One modality', 'نمط واحد'], ['Négligence sévère', 'Profound', 'إهمال شديد'],
  ])),
];

export function nihssSeverity(total: number | null): string | null {
  if (!isNum(total)) return null;
  if (total === 0) return 'NONE';
  if (total <= 4) return 'MINOR';
  if (total <= 15) return 'MODERATE';
  if (total <= 20) return 'MOD_SEVERE';
  return 'SEVERE';
}

const NIHSS: RecordTypeDef = {
  key: 'NIHSS',
  module: 'NEURO',
  label: L('Score NIHSS (AVC)', 'NIHSS (stroke)', 'مقياس NIHSS (السكتة)'),
  sections: { test: S.test, nihss: S.nihss, result: S.result, notes: S.notes },
  fields: [
    { key: 'moment', section: 'test', type: 'select', label: L('Moment', 'When', 'التوقيت'), options: [
      opt('ADMISSION', 'Admission', 'Admission', 'الدخول'), opt('H24', 'À 24 h', 'At 24 h', 'بعد 24 ساعة'), opt('DISCHARGE', 'Sortie', 'Discharge', 'الخروج'), opt('FOLLOWUP', 'Suivi', 'Follow-up', 'متابعة'),
    ] },
    ...NIHSS_ITEMS,
    ...conclusionFields(),
  ],
  computed: [
    { key: 'nihss', section: 'result', label: L('NIHSS (/42)', 'NIHSS (/42)', 'NIHSS (/42)'), compute: (d) => itemsTotal(d, NIHSS_ITEMS.map((i) => i.key)) },
    { key: 'severity', section: 'result', format: 'text', label: L('Sévérité', 'Severity', 'الشدة'), options: [
      opt('NONE', 'Pas de déficit', 'No deficit', 'لا عجز'),
      opt('MINOR', 'AVC mineur', 'Minor stroke', 'سكتة بسيطة'),
      opt('MODERATE', 'AVC modéré', 'Moderate stroke', 'سكتة متوسطة'),
      opt('MOD_SEVERE', 'AVC modéré à sévère', 'Moderate to severe stroke', 'سكتة متوسطة إلى شديدة'),
      opt('SEVERE', 'AVC sévère', 'Severe stroke', 'سكتة شديدة'),
    ], compute: (d) => nihssSeverity(d.nihss) },
  ],
  flags: [
    { key: 'severe', level: 'danger', label: L('AVC sévère (NIHSS > 20)', 'Severe stroke (NIHSS > 20)', 'سكتة شديدة'), when: (d) => isNum(d.nihss) && d.nihss > 20 },
  ],
  charts: [{ field: 'nihss', normal: { max: 0 } }],
  summary: ['moment', 'nihss', 'severity'],
};

// ─── Cognitive tests ──────────────────────────────────────────────────────

export function cognitiveLevel(test: unknown, adjusted: number | null): string | null {
  if (!isNum(adjusted)) return null;
  const normalFrom = test === 'MOCA' ? 26 : 24;
  if (adjusted >= normalFrom) return 'NORMAL';
  if (adjusted >= 18) return 'MILD';
  if (adjusted >= 10) return 'MODERATE';
  return 'SEVERE';
}

const COGNITIVE_TEST: RecordTypeDef = {
  key: 'COGNITIVE_TEST',
  module: 'NEURO',
  label: L('Évaluation cognitive (MMSE, MoCA)', 'Cognitive test (MMSE, MoCA)', 'التقييم المعرفي'),
  sections: { test: S.test, result: S.result, notes: S.notes },
  fields: [
    { key: 'test', section: 'test', type: 'select', required: true, label: L('Test', 'Test', 'الاختبار'), options: [opt('MMSE', 'MMSE', 'MMSE', 'MMSE'), opt('MOCA', 'MoCA', 'MoCA', 'MoCA')] },
    { key: 'score', section: 'test', type: 'number', unit: '/30', min: 0, max: 30, decimals: 0, required: true, label: L('Score brut', 'Raw score', 'النتيجة الخام') },
    { key: 'schoolingYears', section: 'test', type: 'number', min: 0, max: 30, decimals: 0, carry: true, label: L('Années de scolarité', 'Years of schooling', 'سنوات الدراسة') },
    { key: 'domains', section: 'test', type: 'multi', label: L('Domaines touchés', 'Weak areas', 'المجالات المتأثرة'), options: [
      opt('MEMORY', 'Mémoire', 'Memory', 'الذاكرة'), opt('ORIENTATION', 'Orientation', 'Orientation', 'التوجه'), opt('ATTENTION', 'Attention, calcul', 'Attention, calculation', 'الانتباه والحساب'),
      opt('LANGUAGE', 'Langage', 'Language', 'اللغة'), opt('EXECUTIVE', 'Fonctions exécutives', 'Executive functions', 'الوظائف التنفيذية'), opt('VISUOSPATIAL', 'Visuo-spatial', 'Visuospatial', 'البصري المكاني'),
    ] },
    ...conclusionFields(),
  ],
  computed: [
    { key: 'adjusted', section: 'result', unit: '/30', label: L('Score retenu', 'Final score', 'النتيجة المعتمدة'),
      compute: (d) => (!isNum(d.score) ? null : d.test === 'MOCA' && isNum(d.schoolingYears) && d.schoolingYears <= 12 ? Math.min(30, d.score + 1) : d.score) },
    { key: 'level', section: 'result', format: 'text', label: L('Interprétation', 'Interpretation', 'التفسير'), options: [
      opt('NORMAL', 'Normal', 'Normal', 'طبيعي'),
      opt('MILD', 'Atteinte légère', 'Mild impairment', 'ضعف خفيف'),
      opt('MODERATE', 'Atteinte modérée', 'Moderate impairment', 'ضعف متوسط'),
      opt('SEVERE', 'Atteinte sévère', 'Severe impairment', 'ضعف شديد'),
    ], compute: (d) => cognitiveLevel(d.test, d.adjusted) },
  ],
  flags: [
    { key: 'impaired', level: 'warning', label: L('Score pathologique : bilan étiologique (biologie, imagerie)', 'Abnormal score: look for a cause (labs, imaging)', 'نتيجة غير طبيعية: البحث عن السبب'), when: (d) => !!d.level && d.level !== 'NORMAL' },
  ],
  charts: [{ field: 'adjusted' }],
  summary: ['test', 'adjusted', 'level'],
};

// ─── Multiple sclerosis (EDSS) ────────────────────────────────────────────

const EDSS_STEPS = [0, 1, 1.5, 2, 2.5, 3, 3.5, 4, 4.5, 5, 5.5, 6, 6.5, 7, 7.5, 8, 8.5, 9, 9.5, 10];
const EDSS_HINTS: Record<string, [string, string, string]> = {
  '0': ['examen normal', 'normal exam', 'فحص طبيعي'],
  '4': ['marche 500 m sans aide', 'walks 500 m unaided', 'يمشي 500 م دون مساعدة'],
  '6': ['aide unilatérale pour 100 m', 'one-sided aid for 100 m', 'مساعدة من جهة واحدة لـ 100 م'],
  '6.5': ['aide bilatérale pour 20 m', 'two-sided aid for 20 m', 'مساعدة من الجهتين لـ 20 م'],
  '7': ['fauteuil roulant', 'wheelchair', 'كرسي متحرك'],
  '8': ['lit ou fauteuil', 'bed or chair', 'السرير أو الكرسي'],
};

const MS_REVIEW: RecordTypeDef = {
  key: 'MS_REVIEW',
  module: 'NEURO',
  label: L('Suivi de sclérose en plaques (EDSS)', 'Multiple sclerosis review (EDSS)', 'متابعة التصلب المتعدد (EDSS)'),
  sections: { ms: S.ms, treatment: S.treatment, notes: S.notes },
  fields: [
    { key: 'edss', section: 'ms', type: 'select', required: true, label: L('EDSS', 'EDSS', 'EDSS'), options: EDSS_STEPS.map((n) => {
      const v = String(n), h = EDSS_HINTS[v];
      const t = (i: 0 | 1 | 2, comma: boolean) => `${comma ? v.replace('.', ',') : v}${h ? ` · ${h[i]}` : ''}`;
      return { value: v, label: { fr: t(0, true), en: t(1, false), ar: t(2, false) } };
    }) },
    { key: 'relapses', section: 'ms', type: 'number', min: 0, max: 20, decimals: 0, label: L('Poussées depuis la dernière consultation', 'Relapses since the last visit', 'الانتكاسات منذ آخر زيارة') },
    { key: 'walkingDistance', section: 'ms', type: 'number', unit: 'm', min: 0, max: 10000, decimals: 0, label: L('Périmètre de marche', 'Walking distance', 'مسافة المشي') },
    { key: 'mriActivity', section: 'ms', type: 'select', label: L('IRM', 'MRI', 'الرنين المغناطيسي'), options: [
      opt('STABLE', 'Stable', 'Stable', 'مستقر'), opt('NEW', 'Nouvelles lésions', 'New lesions', 'آفات جديدة'), opt('ENHANCING', 'Lésions actives (gadolinium)', 'Active lesions (contrast)', 'آفات نشطة'), opt('NOT_DONE', 'Non faite', 'Not done', 'لم يجر'),
    ] },
    { key: 'treatment', section: 'treatment', type: 'text', carry: true, maxLength: 300, label: L('Traitement de fond', 'Disease-modifying treatment', 'العلاج المعدل للمرض') },
    ...conclusionFields(),
  ],
  computed: [
    { key: 'edssValue', section: 'ms', decimals: 1, label: L('EDSS (valeur)', 'EDSS (value)', 'EDSS (القيمة)'), compute: (d) => (d.edss === undefined ? null : Number(d.edss)) },
  ],
  flags: [
    { key: 'active', level: 'warning', label: L('Maladie active (poussée ou IRM) : discuter l\'escalade thérapeutique', 'Active disease (relapse or MRI): consider escalation', 'مرض نشط: مناقشة تصعيد العلاج'),
      when: (d) => (d.relapses ?? 0) > 0 || d.mriActivity === 'NEW' || d.mriActivity === 'ENHANCING' },
    { key: 'aid', level: 'info', label: L('EDSS ≥ 6 : aide à la marche, rééducation', 'EDSS ≥ 6: walking aid, rehabilitation', 'EDSS ≥ 6: مساعدة على المشي'), when: (d) => (d.edssValue ?? 0) >= 6 },
  ],
  charts: [{ field: 'edssValue' }],
  summary: ['edss', 'relapses', 'mriActivity'],
};

// ─── Epilepsy review ──────────────────────────────────────────────────────

const EPILEPSY_REVIEW: RecordTypeDef = {
  key: 'EPILEPSY_REVIEW',
  module: 'NEURO',
  label: L('Suivi d\'épilepsie', 'Epilepsy review', 'متابعة الصرع'),
  sections: { seizures: S.seizures, treatment: S.treatment, notes: S.notes },
  fields: [
    { key: 'seizures', section: 'seizures', type: 'number', min: 0, max: 1000, decimals: 0, required: true, label: L('Nombre de crises', 'Number of seizures', 'عدد النوبات') },
    { key: 'lastSeizure', section: 'seizures', type: 'date', label: L('Dernière crise', 'Last seizure', 'آخر نوبة') },
    { key: 'types', section: 'seizures', type: 'multi', carry: true, label: L('Types de crises', 'Seizure types', 'أنواع النوبات'), options: [
      opt('FOCAL_AWARE', 'Focale sans rupture de contact', 'Focal, aware', 'بؤرية مع وعي'),
      opt('FOCAL_IMPAIRED', 'Focale avec rupture de contact', 'Focal, impaired awareness', 'بؤرية مع فقدان الوعي'),
      opt('TONIC_CLONIC', 'Tonico-clonique généralisée', 'Generalised tonic-clonic', 'توترية رمعية معممة'),
      opt('ABSENCE', 'Absences', 'Absences', 'غيبة'),
      opt('MYOCLONIC', 'Myoclonies', 'Myoclonic', 'رمع عضلي'),
    ] },
    { key: 'triggers', section: 'seizures', type: 'multi', label: L('Facteurs déclenchants', 'Triggers', 'المحفزات'), options: [
      opt('MISSED_DOSE', 'Oubli de traitement', 'Missed doses', 'نسيان الدواء'), opt('SLEEP', 'Manque de sommeil', 'Lack of sleep', 'قلة النوم'), opt('ALCOHOL', 'Alcool', 'Alcohol', 'الكحول'), opt('FEVER', 'Fièvre / infection', 'Fever / infection', 'الحمى'), opt('STRESS', 'Stress', 'Stress', 'التوتر'),
    ] },
    { key: 'treatment', section: 'treatment', type: 'text', carry: true, maxLength: 400, label: L('Antiépileptiques', 'Anti-seizure medicines', 'أدوية الصرع') },
    { key: 'adherence', section: 'treatment', type: 'select', label: L('Observance', 'Adherence', 'الالتزام'), options: [
      opt('GOOD', 'Bonne', 'Good', 'جيد'), opt('PARTIAL', 'Oublis', 'Some missed doses', 'نسيان أحيانًا'), opt('POOR', 'Mauvaise', 'Poor', 'ضعيف'),
    ] },
    { key: 'sideEffects', section: 'treatment', type: 'text', maxLength: 300, label: L('Effets indésirables', 'Side effects', 'الآثار الجانبية') },
    { key: 'childbearing', section: 'treatment', type: 'boolean', carry: true, label: L('Femme en âge de procréer (valproate : programme de prévention)', 'Woman who could become pregnant (valproate: prevention programme)', 'امرأة في سن الإنجاب') },
    ...conclusionFields(),
  ],
  flags: [
    { key: 'driving', level: 'info', label: L('Crise depuis moins d\'un an : conduite automobile déconseillée', 'Seizure within a year: should not drive', 'نوبة خلال سنة: لا يُنصح بالقيادة'),
      when: (d, ctx) => !!d.lastSeizure && (Date.parse(ctx.recordedOn) - Date.parse(d.lastSeizure)) / 86400000 < 365 },
    { key: 'adherence', level: 'warning', label: L('Observance insuffisante', 'Poor adherence', 'التزام ضعيف'), when: (d) => d.adherence === 'POOR' || (d.triggers ?? []).includes('MISSED_DOSE') },
    { key: 'valproate', level: 'danger', label: L('Valproate chez une femme en âge de procréer : contraception et accord de soins', 'Valproate in a woman who could become pregnant: contraception and consent', 'فالبروات لدى امرأة في سن الإنجاب'),
      when: (d) => d.childbearing === true && /valpro|depakin|dépakin|depakote/i.test(String(d.treatment ?? '')) },
  ],
  charts: [{ field: 'seizures', normal: { max: 0 } }],
  summary: ['seizures', 'lastSeizure', 'adherence'],
};

// ─── Headache review ──────────────────────────────────────────────────────

const HEADACHE_REVIEW: RecordTypeDef = {
  key: 'HEADACHE_REVIEW',
  module: 'NEURO',
  label: L('Suivi des céphalées / migraine', 'Headache / migraine review', 'متابعة الصداع / الشقيقة'),
  sections: { headache: S.headache, treatment: S.treatment, notes: S.notes },
  fields: [
    { key: 'headacheDays', section: 'headache', type: 'number', min: 0, max: 31, decimals: 0, required: true, label: L('Jours avec céphalée', 'Days with headache', 'أيام الصداع') },
    { key: 'migraineDays', section: 'headache', type: 'number', min: 0, max: 31, decimals: 0, label: L('Jours de migraine', 'Migraine days', 'أيام الشقيقة') },
    { key: 'acuteDays', section: 'headache', type: 'number', min: 0, max: 31, decimals: 0, label: L('Jours avec traitement de crise', 'Days with acute medicine', 'أيام تناول دواء النوبة') },
    { key: 'acuteKind', section: 'headache', type: 'select', label: L('Traitement de crise', 'Acute medicine', 'دواء النوبة'), options: [
      opt('SIMPLE', 'Antalgiques simples / AINS', 'Simple painkillers / NSAIDs', 'مسكنات بسيطة'),
      opt('TRIPTAN', 'Triptans', 'Triptans', 'التريبتانات'),
      opt('COMBINATION', 'Associations, opioïdes', 'Combinations, opioids', 'مركبات، أفيونيات'),
    ] },
    { key: 'intensity', section: 'headache', type: 'number', min: 0, max: 10, decimals: 0, label: L('Intensité moyenne (0-10)', 'Average intensity (0-10)', 'متوسط الشدة (0-10)') },
    { key: 'redFlags', section: 'headache', type: 'multi', label: L('Signes d\'alerte', 'Warning signs', 'علامات الإنذار'), options: [
      opt('THUNDERCLAP', 'Début brutal (coup de tonnerre)', 'Sudden onset (thunderclap)', 'بداية مفاجئة'),
      opt('NEW_AFTER_50', 'Nouvelle céphalée après 50 ans', 'New headache after 50', 'صداع جديد بعد 50 سنة'),
      opt('NEURO_DEFICIT', 'Déficit neurologique', 'Neurological deficit', 'عجز عصبي'),
      opt('FEVER', 'Fièvre, raideur de nuque', 'Fever, stiff neck', 'حمى وتيبس الرقبة'),
      opt('PROGRESSIVE', 'Aggravation progressive', 'Getting steadily worse', 'تفاقم تدريجي'),
    ] },
    { key: 'prophylaxis', section: 'treatment', type: 'text', carry: true, maxLength: 300, label: L('Traitement de fond', 'Preventive treatment', 'العلاج الوقائي') },
    ...conclusionFields(),
  ],
  flags: [
    { key: 'redFlags', level: 'danger', label: L('Signe d\'alerte : imagerie cérébrale', 'Warning sign: brain imaging', 'علامة إنذار: تصوير الدماغ'), when: (d) => (d.redFlags ?? []).length > 0 },
    { key: 'overuse', level: 'warning', label: L('Abus médicamenteux probable', 'Likely medication overuse', 'إفراط محتمل في الأدوية'),
      when: (d) => isNum(d.acuteDays) && (d.acuteDays >= 15 || (d.acuteDays >= 10 && (d.acuteKind === 'TRIPTAN' || d.acuteKind === 'COMBINATION'))) },
    { key: 'chronic', level: 'warning', label: L('Céphalées ≥ 15 j/mois : forme chronique', 'Headache ≥ 15 days a month: chronic', 'صداع ≥ 15 يومًا شهريًا: مزمن'), when: (d) => (d.headacheDays ?? 0) >= 15 },
    { key: 'prophylaxis', level: 'info', label: L('≥ 4 jours de migraine par mois : traitement de fond à discuter', '≥ 4 migraine days a month: consider prevention', '≥ 4 أيام شقيقة شهريًا: مناقشة الوقاية'), when: (d) => (d.migraineDays ?? 0) >= 4 && !d.prophylaxis },
  ],
  charts: [{ field: 'headacheDays' }, { field: 'migraineDays' }, { field: 'acuteDays', normal: { max: 9 } }],
  summary: ['headacheDays', 'migraineDays', 'acuteDays', 'intensity'],
};

export const NEURO_RECORD_TYPES: RecordTypeDef[] = [NEURO_EXAM, GCS, NIHSS, COGNITIVE_TEST, MS_REVIEW, EPILEPSY_REVIEW, HEADACHE_REVIEW];
