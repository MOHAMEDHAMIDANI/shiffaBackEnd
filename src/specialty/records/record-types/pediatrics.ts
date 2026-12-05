/**
 * Pediatrics: the newborn record (module NEONATAL) and development checks
 * (module DEVELOPMENT). Growth curves and vaccines live in the health booklet.
 *
 * References (check before relying on them):
 * - Preterm < 37 weeks, low birth weight < 2500 g (WHO).
 * - APGAR at 5 min < 7 is abnormal.
 * - Developmental red flags: commonly used ages (no social smile at 3 months,
 *   no head control at 4 months, not sitting at 9 months, not walking at
 *   18 months, no words at 16 months, no two-word phrases at 24 months, any
 *   loss of skills).
 */
import { daysBetween } from './engine';
import { L, opt, conclusionFields, isNum, NORMAL_ABNORMAL } from './helpers';
import type { RecordTypeDef } from './types';

/** Age in whole months on a day (null without a birth date). */
export function ageMonths(dob: string | null, day: string): number | null {
  if (!dob || daysBetween(dob, day) < 0) return null;
  const [by, bm, bd] = dob.slice(0, 10).split('-').map(Number);
  const [y, m, d] = day.slice(0, 10).split('-').map(Number);
  // calendar months: a month is complete on the same day-of-month
  return (y - by) * 12 + (m - bm) - (d < bd ? 1 : 0);
}

const S = {
  birth: L('Naissance', 'Birth', 'الولادة'),
  measures: L('Mensurations', 'Measurements', 'القياسات'),
  screening: L('Dépistages', 'Screening', 'الفحوص'),
  first_days: L('Premiers jours', 'First days', 'الأيام الأولى'),
  domains: L('Acquisitions', 'Milestones', 'المكتسبات'),
  red_flags: L('Signes d\'alerte', 'Red flags', 'علامات الإنذار'),
  daily: L('Vie quotidienne', 'Daily life', 'الحياة اليومية'),
  notes: L('Conclusion', 'Conclusion', 'الخلاصة'),
};

const DOMAIN = [
  opt('OK', 'Acquis pour l\'âge', 'Age-appropriate', 'مناسب للعمر'),
  opt('BORDERLINE', 'À surveiller', 'Borderline', 'يحتاج مراقبة'),
  opt('DELAYED', 'En retard', 'Delayed', 'متأخر'),
  opt('NA', 'Non évalué', 'Not assessed', 'لم يُقيّم'),
];

// ─── Newborn record ───────────────────────────────────────────────────────

const NEWBORN: RecordTypeDef = {
  key: 'NEWBORN',
  module: 'NEONATAL',
  label: L('Fiche du nouveau-né', 'Newborn record', 'بطاقة المولود'),
  sections: { birth: S.birth, measures: S.measures, screening: S.screening, first_days: S.first_days, notes: S.notes },
  fields: [
    { key: 'gaWeeks', section: 'birth', type: 'number', unit: 'SA', min: 22, max: 44, decimals: 0, label: L('Terme à la naissance', 'Gestational age at birth', 'عمر الحمل عند الولادة') },
    { key: 'deliveryMode', section: 'birth', type: 'select', label: L('Accouchement', 'Delivery', 'الولادة'), options: [
      opt('VAGINAL', 'Voie basse', 'Vaginal', 'طبيعية'),
      opt('INSTRUMENTAL', 'Voie basse instrumentale', 'Assisted vaginal', 'طبيعية بمساعدة أدوات'),
      opt('CESAREAN', 'Césarienne', 'C-section', 'قيصرية'),
    ] },
    { key: 'apgar1', section: 'birth', type: 'number', min: 0, max: 10, decimals: 0, label: L('Apgar à 1 min', 'Apgar at 1 min', 'أبغار في الدقيقة 1') },
    { key: 'apgar5', section: 'birth', type: 'number', min: 0, max: 10, decimals: 0, label: L('Apgar à 5 min', 'Apgar at 5 min', 'أبغار في الدقيقة 5') },
    { key: 'resuscitation', section: 'birth', type: 'boolean', label: L('Réanimation à la naissance', 'Resuscitation at birth', 'إنعاش عند الولادة') },
    { key: 'birthWeight', section: 'measures', type: 'number', unit: 'g', min: 300, max: 7000, decimals: 0, label: L('Poids de naissance', 'Birth weight', 'الوزن عند الولادة') },
    { key: 'birthLength', section: 'measures', type: 'number', unit: 'cm', min: 25, max: 65, decimals: 1, label: L('Taille de naissance', 'Birth length', 'الطول عند الولادة') },
    { key: 'birthHc', section: 'measures', type: 'number', unit: 'cm', min: 18, max: 45, decimals: 1, label: L('Périmètre crânien', 'Head circumference', 'محيط الرأس') },
    { key: 'hearing', section: 'screening', type: 'select', label: L('Dépistage auditif', 'Hearing screen', 'فحص السمع'), options: [
      opt('PASS', 'Normal', 'Pass', 'طبيعي'), opt('REFER', 'À recontrôler', 'Refer', 'يعاد الفحص'), opt('NOT_DONE', 'Non fait', 'Not done', 'لم يُجرَ'),
    ] },
    { key: 'metabolic', section: 'screening', type: 'select', label: L('Dépistage néonatal (Guthrie)', 'Newborn blood spot', 'فحص الدم لحديثي الولادة'), options: [
      opt('NORMAL', 'Normal', 'Normal', 'طبيعي'), opt('ABNORMAL', 'Anormal', 'Abnormal', 'غير طبيعي'), opt('PENDING', 'En attente', 'Pending', 'قيد الانتظار'), opt('NOT_DONE', 'Non fait', 'Not done', 'لم يُجرَ'),
    ] },
    { key: 'hips', section: 'screening', type: 'select', options: NORMAL_ABNORMAL, label: L('Examen des hanches', 'Hip exam', 'فحص الوركين') },
    { key: 'vitaminK', section: 'first_days', type: 'boolean', label: L('Vitamine K donnée', 'Vitamin K given', 'أُعطي فيتامين K') },
    { key: 'feeding', section: 'first_days', type: 'select', label: L('Alimentation', 'Feeding', 'التغذية'), options: [
      opt('BREAST', 'Allaitement maternel', 'Breastfed', 'رضاعة طبيعية'),
      opt('MIXED', 'Mixte', 'Mixed', 'مختلطة'),
      opt('FORMULA', 'Lait infantile', 'Formula', 'حليب صناعي'),
    ] },
    { key: 'jaundice', section: 'first_days', type: 'select', label: L('Ictère', 'Jaundice', 'اليرقان'), options: [
      opt('NONE', 'Absent', 'None', 'لا يوجد'),
      opt('PHYSIOLOGICAL', 'Physiologique', 'Physiological', 'فيزيولوجي'),
      opt('PHOTOTHERAPY', 'Photothérapie', 'Phototherapy', 'علاج ضوئي'),
    ] },
    { key: 'malformations', section: 'first_days', type: 'text', multiline: true, maxLength: 1000, label: L('Malformations / particularités', 'Malformations / findings', 'تشوهات / ملاحظات') },
    ...conclusionFields(),
  ],
  computed: [
    { key: 'termClass', section: 'birth', format: 'text', label: L('Terme', 'Term', 'المدة'),
      options: [
        opt('EXTREME', 'Très grand prématuré (< 28 SA)', 'Extremely preterm (< 28 weeks)', 'خديج جدا جدا (< 28)'),
        opt('VERY', 'Grand prématuré (28–31 SA)', 'Very preterm (28–31 weeks)', 'خديج جدا (28–31)'),
        opt('PRETERM', 'Prématuré (32–36 SA)', 'Preterm (32–36 weeks)', 'خديج (32–36)'),
        opt('TERM', 'À terme', 'Term', 'مكتمل المدة'),
        opt('POST', 'Post-terme (≥ 42 SA)', 'Post-term (≥ 42 weeks)', 'بعد الموعد (≥ 42)'),
      ],
      compute: (d) => (!isNum(d.gaWeeks) ? null : d.gaWeeks < 28 ? 'EXTREME' : d.gaWeeks < 32 ? 'VERY' : d.gaWeeks < 37 ? 'PRETERM' : d.gaWeeks < 42 ? 'TERM' : 'POST') },
  ],
  flags: [
    { key: 'preterm', level: 'warning', label: L('Prématuré (< 37 SA)', 'Preterm (< 37 weeks)', 'خديج (< 37 أسبوع)'), when: (d) => isNum(d.gaWeeks) && d.gaWeeks < 37 },
    { key: 'very_preterm', level: 'danger', label: L('Grand prématuré (< 32 SA)', 'Very preterm (< 32 weeks)', 'خديج جدا (< 32 أسبوع)'), when: (d) => isNum(d.gaWeeks) && d.gaWeeks < 32 },
    { key: 'lbw', level: 'warning', label: L('Petit poids de naissance (< 2500 g)', 'Low birth weight (< 2500 g)', 'وزن منخفض (< 2500 غ)'), when: (d) => isNum(d.birthWeight) && d.birthWeight < 2500 },
    { key: 'macrosomia', level: 'info', label: L('Macrosomie (≥ 4000 g)', 'Large baby (≥ 4000 g)', 'وزن كبير (≥ 4000 غ)'), when: (d) => isNum(d.birthWeight) && d.birthWeight >= 4000 },
    { key: 'apgar', level: 'danger', label: L('Apgar à 5 min < 7', 'Apgar at 5 min < 7', 'أبغار 5 دقائق < 7'), when: (d) => isNum(d.apgar5) && d.apgar5 < 7 },
    { key: 'hearing', level: 'warning', label: L('Dépistage auditif à refaire', 'Repeat hearing screen', 'إعادة فحص السمع'), when: (d) => d.hearing === 'REFER' },
    { key: 'metabolic', level: 'danger', label: L('Dépistage néonatal anormal', 'Abnormal newborn screen', 'فحص حديثي الولادة غير طبيعي'), when: (d) => d.metabolic === 'ABNORMAL' },
    { key: 'hips', level: 'warning', label: L('Hanches anormales : échographie', 'Abnormal hips: ultrasound', 'وركان غير طبيعيين: أشعة'), when: (d) => d.hips === 'ABNORMAL' },
    { key: 'no_vitk', level: 'info', label: L('Vitamine K non notée', 'Vitamin K not recorded', 'فيتامين K غير مسجل'), when: (d) => d.vitaminK !== true },
  ],
  summary: ['gaWeeks', 'birthWeight', 'apgar5', 'feeding', 'hearing'],
};

// ─── Development check ────────────────────────────────────────────────────

const DEVELOPMENT_CHECK: RecordTypeDef = {
  key: 'DEVELOPMENT_CHECK',
  module: 'DEVELOPMENT',
  label: L('Bilan du développement', 'Development check', 'تقييم النمو'),
  sections: { domains: S.domains, red_flags: S.red_flags, daily: S.daily, notes: S.notes },
  fields: [
    { key: 'grossMotor', section: 'domains', type: 'select', options: DOMAIN, label: L('Motricité globale', 'Gross motor', 'الحركة الكبرى') },
    { key: 'fineMotor', section: 'domains', type: 'select', options: DOMAIN, label: L('Motricité fine', 'Fine motor', 'الحركة الدقيقة') },
    { key: 'language', section: 'domains', type: 'select', options: DOMAIN, label: L('Langage', 'Language', 'اللغة') },
    { key: 'social', section: 'domains', type: 'select', options: DOMAIN, label: L('Relation et socialisation', 'Social', 'التواصل الاجتماعي') },
    { key: 'vision', section: 'domains', type: 'select', options: NORMAL_ABNORMAL, label: L('Vision', 'Vision', 'البصر') },
    { key: 'hearing', section: 'domains', type: 'select', options: NORMAL_ABNORMAL, label: L('Audition', 'Hearing', 'السمع') },
    { key: 'redFlags', section: 'red_flags', type: 'multi', label: L('Signes d\'alerte', 'Red flags', 'علامات الإنذار'), options: [
      opt('NO_SMILE_3M', 'Pas de sourire réponse à 3 mois', 'No social smile at 3 months', 'لا ابتسامة في 3 أشهر'),
      opt('NO_HEAD_4M', 'Pas de tenue de tête à 4 mois', 'No head control at 4 months', 'لا تحكم بالرأس في 4 أشهر'),
      opt('NO_SITTING_9M', 'Pas de station assise à 9 mois', 'Not sitting at 9 months', 'لا يجلس في 9 أشهر'),
      opt('NO_WALKING_18M', 'Pas de marche à 18 mois', 'Not walking at 18 months', 'لا يمشي في 18 شهرا'),
      opt('NO_WORDS_16M', 'Pas de mots à 16 mois', 'No words at 16 months', 'لا كلمات في 16 شهرا'),
      opt('NO_PHRASES_24M', 'Pas d\'association de mots à 24 mois', 'No two-word phrases at 24 months', 'لا جمل من كلمتين في 24 شهرا'),
      opt('NO_EYE_CONTACT', 'Peu de contact visuel / ne pointe pas', 'Poor eye contact / no pointing', 'ضعف التواصل البصري / لا يشير'),
      opt('REGRESSION', 'Perte d\'acquisitions', 'Loss of skills', 'فقدان مكتسبات'),
      opt('ASYMMETRY', 'Asymétrie motrice', 'Motor asymmetry', 'عدم تناظر حركي'),
    ] },
    { key: 'feeding', section: 'daily', type: 'select', label: L('Alimentation', 'Feeding', 'التغذية'), options: [
      opt('BREAST', 'Allaitement maternel', 'Breastfed', 'رضاعة طبيعية'),
      opt('FORMULA', 'Lait infantile', 'Formula', 'حليب صناعي'),
      opt('DIVERSIFIED', 'Diversification en cours', 'Starting solids', 'بداية التنويع'),
      opt('FAMILY', 'Alimentation familiale', 'Family meals', 'طعام العائلة'),
    ] },
    { key: 'sleep', section: 'daily', type: 'text', maxLength: 300, label: L('Sommeil', 'Sleep', 'النوم') },
    { key: 'school', section: 'daily', type: 'text', maxLength: 300, label: L('Crèche / école', 'Nursery / school', 'الحضانة / المدرسة') },
    ...conclusionFields(),
  ],
  computed: [
    { key: 'ageMonths', section: 'domains', unit: 'mois', label: L('Âge', 'Age', 'العمر'),
      compute: (_d, ctx) => ageMonths(ctx.patient.dateOfBirth, ctx.recordedOn) },
  ],
  flags: [
    { key: 'regression', level: 'danger', label: L('Perte d\'acquisitions : avis spécialisé', 'Loss of skills: specialist referral', 'فقدان مكتسبات: استشارة مختص'), when: (d) => (d.redFlags ?? []).includes('REGRESSION') },
    { key: 'red_flags', level: 'warning', label: L('Signe(s) d\'alerte du développement', 'Developmental red flag(s)', 'علامات إنذار في النمو'),
      when: (d) => (d.redFlags ?? []).some((f: string) => f !== 'REGRESSION') },
    { key: 'delay', level: 'warning', label: L('Retard dans au moins un domaine', 'Delay in at least one area', 'تأخر في مجال واحد على الأقل'),
      when: (d) => ['grossMotor', 'fineMotor', 'language', 'social'].some((k) => d[k] === 'DELAYED') },
    { key: 'senses', level: 'warning', label: L('Vision ou audition anormale', 'Abnormal vision or hearing', 'بصر أو سمع غير طبيعي'), when: (d) => d.vision === 'ABNORMAL' || d.hearing === 'ABNORMAL' },
  ],
  summary: ['ageMonths', 'grossMotor', 'language', 'social', 'redFlags'],
};

export const PEDIATRICS_RECORD_TYPES: RecordTypeDef[] = [NEWBORN, DEVELOPMENT_CHECK];
