/**
 * Therapy session series (module SESSIONS: physiotherapy, speech therapy,
 * physical medicine, psychology) and nutrition (module NUTRITION).
 *
 * References (check before relying on them):
 * - BMI (WHO): < 18.5 underweight, 18.5–24.9 normal, 25–29.9 overweight,
 *   30–34.9 obesity I, 35–39.9 II, ≥ 40 III.
 * - Undernutrition (adults): weight loss ≥ 5 % in 1 month or ≥ 10 % in 6
 *   months, or BMI < 18.5 (< 21 after 70).
 * - Waist (IDF, European cut-offs): increased risk ≥ 94 cm (men) / ≥ 80 cm
 *   (women), high ≥ 102 / ≥ 88.
 * - Energy: 4 kcal per g of protein or carbohydrate, 9 kcal per g of fat.
 */
import { ageOn } from './engine';
import { bmi } from './endocrinology';
import { L, opt, conclusionFields, isNum, round } from './helpers';
import type { EpisodeKindDef, RecordTypeDef, SelectOption } from './types';

const S = {
  session: L('Séance', 'Session', 'الجلسة'),
  work: L('Travail réalisé', 'Work done', 'العمل المنجز'),
  assessment: L('Bilan', 'Assessment', 'التقييم'),
  body: L('Mesures', 'Measurements', 'القياسات'),
  habits: L('Habitudes', 'Habits', 'العادات'),
  goals: L('Objectifs', 'Goals', 'الأهداف'),
  energy: L('Apports', 'Intake', 'المدخول'),
  meals: L('Repas', 'Meals', 'الوجبات'),
  advice: L('Conseils', 'Advice', 'النصائح'),
  notes: L('Conclusion', 'Conclusion', 'الخلاصة'),
};

// ─── Session series ───────────────────────────────────────────────────────

const DISCIPLINES: SelectOption[] = [
  opt('PHYSIO', 'Kinésithérapie', 'Physiotherapy', 'العلاج الطبيعي'),
  opt('SPEECH', 'Orthophonie', 'Speech therapy', 'علاج النطق'),
  opt('OCCUPATIONAL', 'Ergothérapie', 'Occupational therapy', 'العلاج الوظيفي'),
  opt('PSYCHOMOTOR', 'Psychomotricité', 'Psychomotor therapy', 'العلاج النفسي الحركي'),
  opt('PSYCHOTHERAPY', 'Psychothérapie', 'Psychotherapy', 'العلاج النفسي'),
  opt('REHAB', 'Rééducation fonctionnelle', 'Rehabilitation', 'إعادة التأهيل'),
];

export const SESSION_SERIES_EPISODE: EpisodeKindDef = {
  key: 'SESSION_SERIES',
  module: 'SESSIONS',
  startField: 'startDate',
  label: L('Série de séances', 'Course of sessions', 'سلسلة الجلسات'),
  fields: [
    { key: 'discipline', type: 'select', required: true, options: DISCIPLINES, label: L('Discipline', 'Therapy', 'نوع العلاج') },
    { key: 'reason', type: 'text', required: true, maxLength: 200, label: L('Motif', 'Reason', 'السبب'), hint: L('Lombalgie chronique, retard de langage, rééducation post-PTG…', 'Chronic low back pain, speech delay, knee replacement rehab…', 'ألم أسفل الظهر المزمن، تأخر الكلام…') },
    { key: 'startDate', type: 'date', required: true, label: L('Début', 'Start date', 'تاريخ البدء') },
    { key: 'prescribed', type: 'number', min: 1, max: 200, decimals: 0, label: L('Séances prescrites', 'Sessions prescribed', 'الجلسات الموصوفة') },
    { key: 'perWeek', type: 'number', min: 1, max: 14, decimals: 0, label: L('Séances par semaine', 'Sessions a week', 'الجلسات أسبوعيًا') },
    { key: 'prescriber', type: 'text', maxLength: 120, label: L('Prescripteur', 'Prescribed by', 'الطبيب الواصف') },
    { key: 'goals', type: 'text', multiline: true, maxLength: 1000, label: L('Objectifs', 'Goals', 'الأهداف') },
  ],
  closeStatuses: [
    opt('GOALS_MET', 'Objectifs atteints', 'Goals reached', 'تحققت الأهداف'),
    opt('PARTIAL', 'Amélioration partielle', 'Partly better', 'تحسن جزئي'),
    opt('STOPPED', 'Arrêt (abandon, autre prise en charge)', 'Stopped (dropped out, other care)', 'توقف'),
  ],
  banner: (d) => {
    const disc = DISCIPLINES.find((o) => o.value === d.discipline)?.label;
    if (!disc) return null;
    const make = (lang: 'fr' | 'en' | 'ar', word: string) =>
      [disc[lang], d.reason, isNum(d.prescribed) ? `${d.prescribed} ${word}` : ''].filter(Boolean).join(' · ');
    return { fr: make('fr', 'séances prescrites'), en: make('en', 'sessions prescribed'), ar: make('ar', 'جلسة موصوفة') };
  },
};

const THERAPY_SESSION: RecordTypeDef = {
  key: 'THERAPY_SESSION',
  module: 'SESSIONS',
  episodeKind: 'SESSION_SERIES',
  label: L('Séance', 'Session', 'جلسة'),
  sections: { session: S.session, work: S.work },
  fields: [
    { key: 'number', section: 'session', type: 'number', min: 1, max: 500, decimals: 0, required: true, label: L('Séance n°', 'Session no.', 'رقم الجلسة') },
    { key: 'attendance', section: 'session', type: 'select', label: L('Présence', 'Attendance', 'الحضور'), options: [
      opt('PRESENT', 'Présent', 'Attended', 'حاضر'), opt('LATE', 'En retard', 'Late', 'متأخر'), opt('ABSENT', 'Absent', 'Missed', 'غائب'),
    ] },
    { key: 'painBefore', section: 'session', type: 'number', min: 0, max: 10, decimals: 0, label: L('Douleur avant (0-10)', 'Pain before (0-10)', 'الألم قبل (0-10)') },
    { key: 'painAfter', section: 'session', type: 'number', min: 0, max: 10, decimals: 0, label: L('Douleur après (0-10)', 'Pain after (0-10)', 'الألم بعد (0-10)') },
    { key: 'work', section: 'work', type: 'text', multiline: true, maxLength: 2000, label: L('Techniques / exercices', 'Techniques / exercises', 'التقنيات / التمارين') },
    { key: 'progress', section: 'work', type: 'select', label: L('Évolution', 'Progress', 'التطور'), options: [
      opt('BETTER', 'Amélioration', 'Better', 'تحسن'), opt('SAME', 'Stable', 'Same', 'مستقر'), opt('WORSE', 'Aggravation', 'Worse', 'تدهور'),
    ] },
    { key: 'homeProgram', section: 'work', type: 'text', multiline: true, maxLength: 1000, label: L('Exercices à la maison', 'Home exercises', 'تمارين منزلية') },
    { key: 'notes', section: 'work', type: 'text', multiline: true, maxLength: 1000, label: L('Remarques', 'Notes', 'ملاحظات') },
  ],
  computed: [
    { key: 'painRelief', section: 'session', signed: true, decimals: 0, label: L('Gain sur la douleur', 'Pain change', 'تغير الألم'),
      compute: (d) => (isNum(d.painBefore) && isNum(d.painAfter) ? d.painAfter - d.painBefore : null) },
  ],
  flags: [
    { key: 'worse', level: 'warning', label: L('Aggravation : informer le prescripteur', 'Getting worse: tell the prescriber', 'تدهور: إبلاغ الطبيب الواصف'), when: (d) => d.progress === 'WORSE' },
  ],
  charts: [{ field: 'painBefore' }, { field: 'painAfter' }],
  summary: ['number', 'attendance', 'painBefore', 'painAfter', 'progress'],
};

const THERAPY_ASSESSMENT: RecordTypeDef = {
  key: 'THERAPY_ASSESSMENT',
  module: 'SESSIONS',
  episodeKind: 'SESSION_SERIES',
  printable: true,
  label: L('Bilan de rééducation', 'Therapy assessment', 'تقييم العلاج'),
  sections: { assessment: S.assessment, notes: S.notes },
  fields: [
    { key: 'kind', section: 'assessment', type: 'select', required: true, label: L('Bilan', 'Assessment', 'التقييم'), options: [
      opt('INITIAL', 'Bilan initial', 'Initial', 'أولي'), opt('INTERIM', 'Bilan intermédiaire', 'Interim', 'مرحلي'), opt('FINAL', 'Bilan de fin de prise en charge', 'Final', 'نهائي'),
    ] },
    { key: 'findings', section: 'assessment', type: 'text', multiline: true, maxLength: 4000, required: true, label: L('Constatations (amplitudes, force, langage, autonomie…)', 'Findings (movement, strength, language, independence…)', 'الملاحظات') },
    { key: 'functionalScore', section: 'assessment', type: 'number', unit: '%', min: 0, max: 100, decimals: 0, label: L('Score fonctionnel', 'Function score', 'النتيجة الوظيفية'), hint: L('Échelle utilisée précisée dans le texte', 'Name the scale in the text', 'اذكر المقياس في النص') },
    { key: 'goalsMet', section: 'assessment', type: 'select', label: L('Objectifs', 'Goals', 'الأهداف'), options: [
      opt('MET', 'Atteints', 'Reached', 'تحققت'), opt('PARTIAL', 'Partiellement', 'Partly', 'جزئيًا'), opt('NOT_MET', 'Non atteints', 'Not reached', 'لم تتحقق'),
    ] },
    { key: 'moreSessions', section: 'notes', type: 'number', min: 0, max: 200, decimals: 0, label: L('Séances supplémentaires demandées', 'Extra sessions requested', 'جلسات إضافية مطلوبة') },
    ...conclusionFields(),
  ],
  charts: [{ field: 'functionalScore' }],
  summary: ['kind', 'functionalScore', 'goalsMet'],
};

// ─── Nutrition ────────────────────────────────────────────────────────────

export function bmiCategory(v: number | null): string | null {
  if (!isNum(v)) return null;
  if (v < 18.5) return 'UNDER';
  if (v < 25) return 'NORMAL';
  if (v < 30) return 'OVER';
  if (v < 35) return 'OBESE1';
  if (v < 40) return 'OBESE2';
  return 'OBESE3';
}

const NUTRITION_VISIT: RecordTypeDef = {
  key: 'NUTRITION_VISIT',
  module: 'NUTRITION',
  label: L('Consultation de nutrition', 'Nutrition visit', 'استشارة التغذية'),
  sections: { body: S.body, habits: S.habits, goals: S.goals, notes: S.notes },
  fields: [
    { key: 'weight', section: 'body', type: 'number', unit: 'kg', min: 2, max: 350, decimals: 1, required: true, label: L('Poids', 'Weight', 'الوزن') },
    { key: 'height', section: 'body', type: 'number', unit: 'cm', min: 40, max: 230, decimals: 0, carry: true, required: true, label: L('Taille', 'Height', 'الطول') },
    { key: 'waist', section: 'body', type: 'number', unit: 'cm', min: 30, max: 250, decimals: 0, label: L('Tour de taille', 'Waist', 'محيط الخصر') },
    { key: 'bodyFat', section: 'body', type: 'number', unit: '%', min: 2, max: 75, decimals: 1, label: L('Masse grasse (impédancemétrie)', 'Body fat (impedance)', 'نسبة الدهون') },
    { key: 'usualWeight', section: 'body', type: 'number', unit: 'kg', min: 2, max: 350, decimals: 1, carry: true, label: L('Poids habituel', 'Usual weight', 'الوزن المعتاد') },
    { key: 'lossPeriod', section: 'body', type: 'select', label: L('Variation de poids sur', 'Weight change over', 'تغير الوزن خلال'), options: [
      opt('1M', '1 mois', '1 month', 'شهر'), opt('6M', '6 mois', '6 months', '6 أشهر'), opt('LONGER', 'Plus longtemps', 'Longer', 'أطول'),
    ] },
    { key: 'reason', section: 'habits', type: 'select', carry: true, label: L('Motif', 'Reason', 'السبب'), options: [
      opt('WEIGHT_LOSS', 'Perte de poids', 'Lose weight', 'إنقاص الوزن'), opt('WEIGHT_GAIN', 'Prise de poids', 'Gain weight', 'زيادة الوزن'), opt('DIABETES', 'Diabète', 'Diabetes', 'السكري'),
      opt('CARDIO', 'Risque cardiovasculaire', 'Heart risk', 'خطر القلب'), opt('KIDNEY', 'Maladie rénale', 'Kidney disease', 'مرض الكلى'), opt('DIGESTIVE', 'Troubles digestifs', 'Digestive problems', 'مشاكل هضمية'),
      opt('PREGNANCY', 'Grossesse / allaitement', 'Pregnancy / breastfeeding', 'الحمل / الرضاعة'), opt('SPORT', 'Sport', 'Sport', 'الرياضة'), opt('OTHER', 'Autre', 'Other', 'أخرى'),
    ] },
    { key: 'activity', section: 'habits', type: 'select', label: L('Activité physique', 'Physical activity', 'النشاط البدني'), options: [
      opt('SEDENTARY', 'Sédentaire', 'Inactive', 'خامل'), opt('LIGHT', 'Légère (< 150 min/sem)', 'Light (< 150 min/wk)', 'خفيف'), opt('ACTIVE', 'Active (≥ 150 min/sem)', 'Active (≥ 150 min/wk)', 'نشيط'), opt('VERY_ACTIVE', 'Très active', 'Very active', 'نشيط جدًا'),
    ] },
    { key: 'habits', section: 'habits', type: 'multi', label: L('Habitudes à travailler', 'Habits to work on', 'عادات يجب العمل عليها'), options: [
      opt('SNACKING', 'Grignotage', 'Snacking', 'الأكل بين الوجبات'), opt('SUGARY_DRINKS', 'Boissons sucrées', 'Sugary drinks', 'المشروبات السكرية'), opt('SKIPPED_MEALS', 'Repas sautés', 'Skipped meals', 'تخطي الوجبات'),
      opt('LATE_DINNER', 'Dîner tardif', 'Late dinner', 'عشاء متأخر'), opt('LOW_VEG', 'Peu de fruits et légumes', 'Few fruit and vegetables', 'قلة الخضار والفواكه'), opt('FAST_FOOD', 'Restauration rapide', 'Fast food', 'الوجبات السريعة'),
      opt('EMOTIONAL', 'Alimentation émotionnelle', 'Emotional eating', 'الأكل العاطفي'), opt('LOW_WATER', 'Hydratation insuffisante', 'Too little water', 'قلة شرب الماء'),
    ] },
    { key: 'goalWeight', section: 'goals', type: 'number', unit: 'kg', min: 2, max: 350, decimals: 1, carry: true, label: L('Poids objectif', 'Target weight', 'الوزن المستهدف') },
    { key: 'kcalTarget', section: 'goals', type: 'number', unit: 'kcal', min: 500, max: 6000, decimals: 0, carry: true, label: L('Apport énergétique conseillé', 'Advised energy intake', 'المدخول الطاقي الموصى به') },
    ...conclusionFields(),
  ],
  computed: [
    { key: 'bmi', section: 'body', unit: 'kg/m²', decimals: 1, label: L('IMC', 'BMI', 'مؤشر كتلة الجسم'), compute: (d) => bmi(d.weight, d.height) },
    { key: 'bmiCategory', section: 'body', format: 'text', label: L('Corpulence', 'Weight category', 'فئة الوزن'), options: [
      opt('UNDER', 'Maigreur', 'Underweight', 'نحافة'), opt('NORMAL', 'Normale', 'Healthy weight', 'طبيعي'), opt('OVER', 'Surpoids', 'Overweight', 'زيادة الوزن'),
      opt('OBESE1', 'Obésité modérée (I)', 'Obesity class I', 'سمنة درجة 1'), opt('OBESE2', 'Obésité sévère (II)', 'Obesity class II', 'سمنة درجة 2'), opt('OBESE3', 'Obésité massive (III)', 'Obesity class III', 'سمنة درجة 3'),
    ], compute: (d) => bmiCategory(d.bmi) },
    { key: 'weightChange', section: 'body', unit: '%', signed: true, decimals: 1, label: L('Variation par rapport au poids habituel', 'Change from usual weight', 'التغير عن الوزن المعتاد'),
      compute: (d) => (isNum(d.weight) && isNum(d.usualWeight) && d.usualWeight > 0 ? round(((d.weight - d.usualWeight) / d.usualWeight) * 100, 1) : null) },
    { key: 'toGoal', section: 'goals', unit: 'kg', signed: true, decimals: 1, label: L('Écart au poids objectif', 'Distance to target', 'الفرق عن الهدف'),
      compute: (d) => (isNum(d.weight) && isNum(d.goalWeight) ? round(d.goalWeight - d.weight, 1) : null) },
  ],
  flags: [
    { key: 'undernutrition', level: 'danger', label: L('Dénutrition', 'Undernutrition', 'سوء التغذية'),
      when: (d, ctx) => {
        const loss = isNum(d.weightChange) ? -d.weightChange : 0;
        const old = (ageOn(ctx.patient.dateOfBirth, ctx.recordedOn) ?? 0) >= 70;
        return (isNum(d.bmi) && d.bmi < (old ? 21 : 18.5)) || (d.lossPeriod === '1M' && loss >= 5) || (d.lossPeriod === '6M' && loss >= 10);
      } },
    { key: 'obesity', level: 'warning', label: L('Obésité (IMC ≥ 30)', 'Obesity (BMI ≥ 30)', 'سمنة'), when: (d) => isNum(d.bmi) && d.bmi >= 30 },
    { key: 'waist', level: 'warning', label: L('Tour de taille élevé : risque cardio-métabolique', 'Large waist: heart and diabetes risk', 'محيط خصر مرتفع: خطر قلبي وأيضي'),
      when: (d, ctx) => isNum(d.waist) && d.waist >= (ctx.patient.sex === 'F' ? 88 : 102) },
  ],
  charts: [{ field: 'weight' }, { field: 'bmi', normal: { min: 18.5, max: 25 } }, { field: 'waist' }],
  summary: ['weight', 'bmi', 'bmiCategory', 'waist'],
};

const DIET_PLAN: RecordTypeDef = {
  key: 'DIET_PLAN',
  module: 'NUTRITION',
  printable: true,
  label: L('Programme alimentaire', 'Diet plan', 'البرنامج الغذائي'),
  sections: { energy: S.energy, meals: S.meals, advice: S.advice },
  fields: [
    { key: 'kcal', section: 'energy', type: 'number', unit: 'kcal', min: 500, max: 6000, decimals: 0, required: true, label: L('Apport énergétique', 'Daily energy', 'الطاقة اليومية') },
    { key: 'proteinPct', section: 'energy', type: 'number', unit: '%', min: 5, max: 60, decimals: 0, label: L('Protéines', 'Protein', 'البروتين') },
    { key: 'carbsPct', section: 'energy', type: 'number', unit: '%', min: 5, max: 80, decimals: 0, label: L('Glucides', 'Carbohydrates', 'الكربوهيدرات') },
    { key: 'fatPct', section: 'energy', type: 'number', unit: '%', min: 5, max: 80, decimals: 0, label: L('Lipides', 'Fat', 'الدهون') },
    { key: 'breakfast', section: 'meals', type: 'text', multiline: true, maxLength: 600, label: L('Petit-déjeuner', 'Breakfast', 'الفطور') },
    { key: 'morningSnack', section: 'meals', type: 'text', maxLength: 300, label: L('Collation du matin', 'Morning snack', 'وجبة خفيفة صباحية') },
    { key: 'lunch', section: 'meals', type: 'text', multiline: true, maxLength: 600, label: L('Déjeuner', 'Lunch', 'الغداء') },
    { key: 'afternoonSnack', section: 'meals', type: 'text', maxLength: 300, label: L('Goûter', 'Afternoon snack', 'وجبة العصر') },
    { key: 'dinner', section: 'meals', type: 'text', multiline: true, maxLength: 600, label: L('Dîner', 'Dinner', 'العشاء') },
    { key: 'prefer', section: 'advice', type: 'text', multiline: true, maxLength: 600, label: L('À privilégier', 'Eat more of', 'يفضل') },
    { key: 'limit', section: 'advice', type: 'text', multiline: true, maxLength: 600, label: L('À limiter', 'Eat less of', 'يقلل') },
    { key: 'water', section: 'advice', type: 'number', unit: 'L', min: 0.5, max: 6, decimals: 1, label: L('Eau', 'Water', 'الماء') },
    { key: 'advice', section: 'advice', type: 'text', multiline: true, maxLength: 1500, label: L('Conseils', 'Advice', 'نصائح') },
  ],
  computed: [
    { key: 'proteinG', section: 'energy', unit: 'g', decimals: 0, label: L('Protéines (g/j)', 'Protein (g/day)', 'البروتين (غ/يوم)'), compute: (d) => (isNum(d.kcal) && isNum(d.proteinPct) ? round((d.kcal * d.proteinPct) / 100 / 4, 0) : null) },
    { key: 'carbsG', section: 'energy', unit: 'g', decimals: 0, label: L('Glucides (g/j)', 'Carbohydrates (g/day)', 'الكربوهيدرات (غ/يوم)'), compute: (d) => (isNum(d.kcal) && isNum(d.carbsPct) ? round((d.kcal * d.carbsPct) / 100 / 4, 0) : null) },
    { key: 'fatG', section: 'energy', unit: 'g', decimals: 0, label: L('Lipides (g/j)', 'Fat (g/day)', 'الدهون (غ/يوم)'), compute: (d) => (isNum(d.kcal) && isNum(d.fatPct) ? round((d.kcal * d.fatPct) / 100 / 9, 0) : null) },
  ],
  flags: [
    { key: 'split', level: 'warning', label: L('La répartition protéines / glucides / lipides ne fait pas 100 %', 'Protein / carbs / fat do not add up to 100 %', 'التوزيع لا يساوي 100 %'),
      when: (d) => isNum(d.proteinPct) && isNum(d.carbsPct) && isNum(d.fatPct) && d.proteinPct + d.carbsPct + d.fatPct !== 100 },
  ],
  summary: ['kcal', 'proteinPct', 'carbsPct', 'fatPct'],
};

export const SESSIONS_RECORD_TYPES: RecordTypeDef[] = [THERAPY_SESSION, THERAPY_ASSESSMENT];
export const NUTRITION_RECORD_TYPES: RecordTypeDef[] = [NUTRITION_VISIT, DIET_PLAN];
