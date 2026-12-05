/**
 * Patient diaries: entries the patient (or a family member who manages their
 * account) writes from "Mes suivis", one per event or measurement. The treating
 * doctor sees them in their module (NEURO, DIABETES) as a flowsheet and trend.
 *
 * Thresholds (check before relying on them):
 * - A convulsive seizure lasting ≥ 5 minutes is status epilepticus: emergency.
 *   3 seizures or more in 24 h = cluster.
 * - Capillary glucose (g/L, as in Algerian practice): hypoglycemia < 0.70,
 *   level 2 (severe) < 0.54 (ADA). Usual targets: fasting / before meals
 *   0.80–1.30, 2 h after a meal < 1.80. Above 2.50: look for ketones if
 *   type 1 or unwell.
 */
import { L, opt } from './helpers';
import type { RecordTypeDef } from './types';

const S = {
  event: L('Crise', 'Seizure', 'النوبة'),
  pain: L('Douleur', 'Pain', 'الألم'),
  medicine: L('Traitement pris', 'Medicine taken', 'الدواء المتناول'),
  measure: L('Mesure', 'Reading', 'القياس'),
  notes: L('Remarques', 'Notes', 'ملاحظات'),
};

const MOMENT_OF_DAY = [
  opt('MORNING', 'Matin', 'Morning', 'الصباح'),
  opt('AFTERNOON', 'Après-midi', 'Afternoon', 'بعد الظهر'),
  opt('EVENING', 'Soir', 'Evening', 'المساء'),
  opt('NIGHT', 'Nuit / pendant le sommeil', 'Night / during sleep', 'الليل / أثناء النوم'),
];

const note = (section = 'notes') => ({
  key: 'note', section, type: 'text' as const, multiline: true, maxLength: 500,
  label: L('Remarque', 'Note', 'ملاحظة'),
  hint: L('Ce que vous voulez dire à votre médecin', 'What you want your doctor to know', 'ما تريد أن يعرفه طبيبك'),
});

// ─── Seizure diary ─────────────────────────────────────────────────────────

const SEIZURE_DIARY: RecordTypeDef = {
  key: 'SEIZURE_DIARY',
  module: 'NEURO',
  patientDiary: true,
  label: L('Journal des crises', 'Seizure diary', 'سجل النوبات'),
  sections: { event: S.event, notes: S.notes },
  fields: [
    { key: 'count', section: 'event', type: 'number', min: 1, max: 50, decimals: 0, required: true, label: L('Nombre de crises ce jour', 'Seizures that day', 'عدد النوبات في هذا اليوم') },
    { key: 'moment', section: 'event', type: 'select', label: L('Moment', 'When', 'التوقيت'), options: MOMENT_OF_DAY },
    { key: 'kind', section: 'event', type: 'select', label: L('Type de crise', 'Kind of seizure', 'نوع النوبة'), options: [
      opt('CONVULSIVE', 'Convulsions (tout le corps)', 'Convulsions (whole body)', 'تشنجات (الجسم كله)'),
      opt('FOCAL', 'Mouvements d\'une partie du corps', 'Movements of one part of the body', 'حركات في جزء من الجسم'),
      opt('ABSENCE', 'Absence, regard fixe', 'Absence, staring', 'غيبة، تحديق'),
      opt('AURA', 'Sensation inhabituelle seule (aura)', 'Unusual feeling only (aura)', 'إحساس غير عادي فقط'),
      opt('UNKNOWN', 'Je ne sais pas', 'I don\'t know', 'لا أعرف'),
    ] },
    { key: 'durationMin', section: 'event', type: 'number', unit: 'min', min: 0, max: 240, decimals: 1, label: L('Durée (environ)', 'Duration (about)', 'المدة (تقريبًا)') },
    { key: 'lostConsciousness', section: 'event', type: 'boolean', label: L('Perte de connaissance', 'Lost consciousness', 'فقدان الوعي') },
    { key: 'injury', section: 'event', type: 'boolean', label: L('Blessure ou morsure de langue', 'Injury or tongue bite', 'إصابة أو عض اللسان') },
    { key: 'rescue', section: 'event', type: 'boolean', label: L('Traitement de secours donné', 'Rescue medicine given', 'أُعطي دواء الإسعاف') },
    { key: 'triggers', section: 'event', type: 'multi', label: L('Ce qui a pu la provoquer', 'What may have caused it', 'ما قد يكون سببها'), options: [
      opt('MISSED_DOSE', 'Oubli de traitement', 'Missed dose', 'نسيان الدواء'),
      opt('SLEEP', 'Manque de sommeil', 'Lack of sleep', 'قلة النوم'),
      opt('FEVER', 'Fièvre / maladie', 'Fever / illness', 'حمى / مرض'),
      opt('STRESS', 'Stress', 'Stress', 'التوتر'),
      opt('ALCOHOL', 'Alcool', 'Alcohol', 'الكحول'),
      opt('SCREEN', 'Écrans, lumières clignotantes', 'Screens, flashing lights', 'الشاشات، الأضواء الوامضة'),
      opt('PERIOD', 'Règles', 'Period', 'الدورة الشهرية'),
    ] },
    note(),
  ],
  flags: [
    { key: 'status', level: 'danger', label: L('Crise de 5 minutes ou plus : urgence, appelez les secours', 'Seizure of 5 minutes or more: emergency, call for help', 'نوبة 5 دقائق أو أكثر: حالة طارئة، اتصل بالإسعاف'),
      when: (d) => (d.durationMin ?? 0) >= 5 },
    { key: 'cluster', level: 'warning', label: L('Crises en série (3 ou plus) : prévenez votre médecin', 'Cluster of seizures (3 or more): tell your doctor', 'نوبات متتالية (3 أو أكثر): أخبر طبيبك'),
      when: (d) => (d.count ?? 0) >= 3 },
    { key: 'injury', level: 'warning', label: L('Blessure pendant la crise', 'Injury during the seizure', 'إصابة أثناء النوبة'), when: (d) => d.injury === true },
    { key: 'missed', level: 'info', label: L('Oubli de traitement', 'Missed dose', 'نسيان الدواء'), when: (d) => (d.triggers ?? []).includes('MISSED_DOSE') },
  ],
  charts: [{ field: 'count', normal: { max: 0 } }],
  summary: ['count', 'kind', 'durationMin', 'moment'],
};

// ─── Headache diary ────────────────────────────────────────────────────────

const HEADACHE_DIARY: RecordTypeDef = {
  key: 'HEADACHE_DIARY',
  module: 'NEURO',
  patientDiary: true,
  label: L('Journal des maux de tête', 'Headache diary', 'سجل الصداع'),
  sections: { pain: S.pain, medicine: S.medicine, notes: S.notes },
  fields: [
    { key: 'intensity', section: 'pain', type: 'number', min: 0, max: 10, decimals: 0, required: true, label: L('Intensité (0 à 10)', 'Intensity (0 to 10)', 'الشدة (من 0 إلى 10)'),
      hint: L('0 = aucune douleur, 10 = la pire douleur imaginable', '0 = no pain, 10 = worst pain imaginable', '0 = لا ألم، 10 = أسوأ ألم يمكن تخيله') },
    { key: 'durationH', section: 'pain', type: 'number', unit: 'h', min: 0, max: 72, decimals: 1, label: L('Durée', 'Duration', 'المدة') },
    { key: 'moment', section: 'pain', type: 'select', label: L('Début', 'Started', 'البداية'), options: MOMENT_OF_DAY },
    { key: 'side', section: 'pain', type: 'select', label: L('Où', 'Where', 'المكان'), options: [
      opt('ONE_SIDE', 'D\'un seul côté', 'One side', 'جهة واحدة'),
      opt('BOTH', 'Des deux côtés / toute la tête', 'Both sides / whole head', 'الجهتان / الرأس كله'),
      opt('FOREHEAD', 'Front, autour des yeux', 'Forehead, around the eyes', 'الجبهة، حول العينين'),
      opt('NECK', 'Nuque', 'Back of the neck', 'مؤخرة الرقبة'),
    ] },
    { key: 'symptoms', section: 'pain', type: 'multi', label: L('Avec', 'With', 'مع'), options: [
      opt('AURA', 'Troubles visuels avant (aura)', 'Visual disturbance before (aura)', 'اضطراب بصري قبلها (هالة)'),
      opt('NAUSEA', 'Nausées, vomissements', 'Nausea, vomiting', 'غثيان، تقيؤ'),
      opt('LIGHT', 'Gêne à la lumière ou au bruit', 'Light or noise hurts', 'انزعاج من الضوء أو الضجيج'),
      opt('THROBBING', 'Douleur qui bat', 'Throbbing pain', 'ألم نابض'),
      opt('WORSE_EFFORT', 'Aggravée par l\'effort', 'Worse with activity', 'يزداد مع الجهد'),
    ] },
    { key: 'triggers', section: 'pain', type: 'multi', label: L('Ce qui a pu la déclencher', 'What may have triggered it', 'ما قد يكون أثارها'), options: [
      opt('STRESS', 'Stress', 'Stress', 'التوتر'),
      opt('SLEEP', 'Sommeil (trop ou pas assez)', 'Sleep (too much or too little)', 'النوم (كثير أو قليل)'),
      opt('MEAL', 'Repas sauté, jeûne', 'Skipped meal, fasting', 'تفويت وجبة، صيام'),
      opt('PERIOD', 'Règles', 'Period', 'الدورة الشهرية'),
      opt('SCREEN', 'Écrans', 'Screens', 'الشاشات'),
      opt('FOOD', 'Aliment, boisson', 'Food, drink', 'طعام، شراب'),
      opt('WEATHER', 'Météo, chaleur', 'Weather, heat', 'الطقس، الحرارة'),
    ] },
    { key: 'medKind', section: 'medicine', type: 'select', label: L('Médicament', 'Medicine', 'الدواء'), options: [
      opt('NONE', 'Aucun', 'None', 'لا شيء'),
      opt('SIMPLE', 'Paracétamol, ibuprofène, aspirine', 'Paracetamol, ibuprofen, aspirin', 'باراسيتامول، إيبوبروفين، أسبرين'),
      opt('TRIPTAN', 'Triptan', 'Triptan', 'تريبتان'),
      opt('COMBINATION', 'Association, codéine, tramadol', 'Combination, codeine, tramadol', 'مركب، كودايين، ترامادول'),
    ] },
    { key: 'medicine', section: 'medicine', type: 'text', maxLength: 120, label: L('Nom et dose', 'Name and dose', 'الاسم والجرعة'), showIf: { field: 'medKind', in: ['SIMPLE', 'TRIPTAN', 'COMBINATION'] } },
    { key: 'relief', section: 'medicine', type: 'select', label: L('Soulagement', 'Relief', 'الارتياح'), showIf: { field: 'medKind', in: ['SIMPLE', 'TRIPTAN', 'COMBINATION'] }, options: [
      opt('FULL', 'Complet', 'Full', 'كامل'),
      opt('PARTIAL', 'Partiel', 'Partial', 'جزئي'),
      opt('NONE', 'Aucun', 'None', 'لا شيء'),
    ] },
    note(),
  ],
  flags: [
    { key: 'severe', level: 'warning', label: L('Douleur très forte : si elle est brutale ou inhabituelle, consultez en urgence', 'Very strong pain: if sudden or unusual, seek urgent care', 'ألم شديد جدًا: إذا كان مفاجئًا أو غير معتاد، اطلب الرعاية العاجلة'),
      when: (d) => (d.intensity ?? 0) >= 9 },
    { key: 'noRelief', level: 'info', label: L('Traitement sans effet', 'Medicine did not help', 'الدواء لم ينفع'), when: (d) => d.relief === 'NONE' },
  ],
  charts: [{ field: 'intensity' }],
  summary: ['intensity', 'durationH', 'medKind', 'relief'],
};

// ─── Blood glucose log ─────────────────────────────────────────────────────

const GLUCOSE_LOG: RecordTypeDef = {
  key: 'GLUCOSE_LOG',
  module: 'DIABETES',
  patientDiary: true,
  label: L('Carnet de glycémie', 'Blood glucose log', 'سجل السكر'),
  sections: { measure: S.measure, notes: S.notes },
  fields: [
    { key: 'glucose', section: 'measure', type: 'number', unit: 'g/L', min: 0.2, max: 6, decimals: 2, required: true, label: L('Glycémie', 'Blood glucose', 'نسبة السكر'),
      hint: L('Ex. : 1,10 g/L (110 mg/dL)', 'E.g. 1.10 g/L (110 mg/dL)', 'مثال: 1.10 غ/ل (110 ملغ/دل)') },
    { key: 'moment', section: 'measure', type: 'select', required: true, label: L('Moment', 'When', 'التوقيت'), options: [
      opt('FASTING', 'À jeun (réveil)', 'Fasting (waking up)', 'صائم (عند الاستيقاظ)'),
      opt('BEFORE_LUNCH', 'Avant le déjeuner', 'Before lunch', 'قبل الغداء'),
      opt('AFTER_LUNCH', '2 h après le déjeuner', '2 h after lunch', 'ساعتان بعد الغداء'),
      opt('BEFORE_DINNER', 'Avant le dîner', 'Before dinner', 'قبل العشاء'),
      opt('AFTER_DINNER', '2 h après le dîner', '2 h after dinner', 'ساعتان بعد العشاء'),
      opt('BEDTIME', 'Au coucher', 'Bedtime', 'عند النوم'),
      opt('NIGHT', 'La nuit', 'At night', 'في الليل'),
      opt('OTHER', 'Autre (malaise…)', 'Other (feeling unwell…)', 'أخرى (توعك…)'),
    ] },
    { key: 'insulin', section: 'measure', type: 'number', unit: 'UI', min: 0, max: 200, decimals: 0, label: L('Insuline injectée', 'Insulin injected', 'الأنسولين المحقون') },
    { key: 'symptoms', section: 'measure', type: 'boolean', label: L('Malaise (sueurs, tremblements, faim…)', 'Felt unwell (sweating, shaking, hunger…)', 'توعك (تعرق، ارتعاش، جوع…)') },
    note(),
  ],
  flags: [
    { key: 'severeHypo', level: 'danger', label: L('Hypoglycémie sévère : prenez du sucre et recontrôlez dans 15 min', 'Severe low: take sugar and check again in 15 min', 'هبوط شديد: تناول السكر وأعد القياس بعد 15 دقيقة'),
      when: (d) => (d.glucose ?? 9) < 0.54 },
    { key: 'hypo', level: 'warning', label: L('Hypoglycémie : prenez 15 g de sucre', 'Low blood sugar: take 15 g of sugar', 'هبوط السكر: تناول 15 غ من السكر'),
      when: (d) => (d.glucose ?? 9) >= 0.54 && d.glucose < 0.7 },
    { key: 'veryHigh', level: 'danger', label: L('Glycémie très élevée : buvez de l\'eau et contactez votre médecin si elle persiste', 'Very high: drink water and call your doctor if it stays high', 'مرتفع جدًا: اشرب الماء واتصل بطبيبك إن استمر'),
      when: (d) => (d.glucose ?? 0) > 3 },
    { key: 'high', level: 'warning', label: L('Glycémie élevée', 'High blood sugar', 'سكر مرتفع'),
      when: (d) => (d.glucose ?? 0) > 2.5 && d.glucose <= 3 },
  ],
  charts: [{ field: 'glucose', normal: { min: 0.7, max: 1.8 } }],
  summary: ['glucose', 'moment', 'insulin'],
};

export const DIARY_RECORD_TYPES: RecordTypeDef[] = [SEIZURE_DIARY, HEADACHE_DIARY, GLUCOSE_LOG];
