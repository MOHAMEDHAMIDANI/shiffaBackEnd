/**
 * Mental health (module MENTAL: psychiatry, child psychiatry, psychology):
 * PHQ-9 (depression), GAD-7 (anxiety), suicide risk assessment and the
 * session notes, which are confidential (see RecordTypeDef.confidential).
 *
 * References (check before relying on them):
 * - PHQ-9 (Kroenke 2001), 9 items scored 0–3, total 0–27: 0–4 minimal, 5–9
 *   mild, 10–14 moderate, 15–19 moderately severe, 20–27 severe. Any answer
 *   other than "not at all" to item 9 needs a suicide risk assessment.
 * - GAD-7 (Spitzer 2006), 7 items scored 0–3, total 0–21: 0–4 minimal, 5–9
 *   mild, 10–14 moderate, 15–21 severe. ≥ 10 = likely anxiety disorder.
 * The risk level below is a structured summary that supports, never
 * replaces, the clinician's judgement.
 */
import { L, opt, conclusionFields, isNum, scaleItem, itemsTotal } from './helpers';
import type { L3, RecordTypeDef, SelectOption } from './types';

const S = {
  weeks2: L('Au cours des 2 dernières semaines, à quelle fréquence le patient a-t-il été gêné par…', 'Over the last 2 weeks, how often has the patient been bothered by…', 'خلال الأسبوعين الماضيين، كم مرة انزعج المريض من…'),
  result: L('Résultat', 'Result', 'النتيجة'),
  ideas: L('Idées suicidaires', 'Suicidal thoughts', 'الأفكار الانتحارية'),
  factors: L('Facteurs de risque et de protection', 'Risk and protective factors', 'عوامل الخطر والحماية'),
  session: L('Séance', 'Session', 'الجلسة'),
  notes: L('Conclusion', 'Conclusion', 'الخلاصة'),
};

const FREQUENCY: SelectOption[] = [
  opt('0', 'Jamais', 'Not at all', 'أبدًا'),
  opt('1', 'Plusieurs jours', 'Several days', 'عدة أيام'),
  opt('2', 'Plus de la moitié des jours', 'More than half the days', 'أكثر من نصف الأيام'),
  opt('3', 'Presque tous les jours', 'Nearly every day', 'تقريبًا كل يوم'),
];
const q = (key: string, label: L3) => scaleItem(key, 'items', label, FREQUENCY);

const SEVERITY_LABELS = {
  MINIMAL: L('Minime', 'Minimal', 'ضئيل'),
  MILD: L('Légère', 'Mild', 'خفيف'),
  MODERATE: L('Modérée', 'Moderate', 'متوسط'),
  MOD_SEVERE: L('Modérément sévère', 'Moderately severe', 'متوسط الشدة'),
  SEVERE: L('Sévère', 'Severe', 'شديد'),
};
const severityOptions = (keys: Array<keyof typeof SEVERITY_LABELS>) => keys.map((k) => ({ value: k, label: SEVERITY_LABELS[k] }));

// ─── PHQ-9 ────────────────────────────────────────────────────────────────

const PHQ_ITEMS = [
  q('item1', L('Peu d\'intérêt ou de plaisir à faire les choses', 'Little interest or pleasure in doing things', 'قلة الاهتمام أو المتعة في القيام بالأشياء')),
  q('item2', L('Tristesse, déprime ou désespoir', 'Feeling down, depressed or hopeless', 'الشعور بالحزن أو الاكتئاب أو اليأس')),
  q('item3', L('Difficultés à s\'endormir ou à rester endormi, ou trop dormir', 'Trouble falling or staying asleep, or sleeping too much', 'صعوبة النوم أو الاستمرار فيه، أو النوم أكثر من اللازم')),
  q('item4', L('Fatigue ou manque d\'énergie', 'Feeling tired or having little energy', 'الشعور بالتعب أو قلة الطاقة')),
  q('item5', L('Peu d\'appétit ou manger trop', 'Poor appetite or overeating', 'ضعف الشهية أو الإفراط في الأكل')),
  q('item6', L('Mauvaise opinion de soi, sentiment d\'échec ou d\'avoir déçu ses proches', 'Feeling bad about oneself, a failure, or having let the family down', 'الشعور بالسوء تجاه النفس أو بالفشل أو بخذلان العائلة')),
  q('item7', L('Difficultés à se concentrer (lecture, télévision)', 'Trouble concentrating (reading, television)', 'صعوبة التركيز (القراءة، التلفاز)')),
  q('item8', L('Lenteur à bouger ou parler, ou au contraire agitation', 'Moving or speaking slowly, or being fidgety and restless', 'بطء الحركة أو الكلام، أو التململ والقلق')),
  q('item9', L('Pensées qu\'il vaudrait mieux être mort ou envie de se faire du mal', 'Thoughts of being better off dead or of self-harm', 'أفكار بأن الموت أفضل أو بإيذاء النفس')),
];

export function phq9Severity(total: number | null): string | null {
  if (!isNum(total)) return null;
  if (total <= 4) return 'MINIMAL';
  if (total <= 9) return 'MILD';
  if (total <= 14) return 'MODERATE';
  if (total <= 19) return 'MOD_SEVERE';
  return 'SEVERE';
}

const PHQ9: RecordTypeDef = {
  key: 'PHQ9',
  module: 'MENTAL',
  label: L('Dépression (PHQ-9)', 'Depression (PHQ-9)', 'الاكتئاب (PHQ-9)'),
  sections: { items: S.weeks2, result: S.result, notes: S.notes },
  fields: [
    ...PHQ_ITEMS,
    { key: 'impact', section: 'result', type: 'select', label: L('Retentissement sur le travail, la maison, les relations', 'Difficulty at work, at home, with others', 'التأثير على العمل والبيت والعلاقات'), options: [
      opt('NONE', 'Pas du tout difficile', 'Not difficult at all', 'غير صعب إطلاقًا'),
      opt('SOMEWHAT', 'Assez difficile', 'Somewhat difficult', 'صعب نوعًا ما'),
      opt('VERY', 'Très difficile', 'Very difficult', 'صعب جدًا'),
      opt('EXTREMELY', 'Extrêmement difficile', 'Extremely difficult', 'صعب للغاية'),
    ] },
    ...conclusionFields(),
  ],
  computed: [
    { key: 'phq9', section: 'result', label: L('Score PHQ-9 (/27)', 'PHQ-9 score (/27)', 'نتيجة PHQ-9 (/27)'), compute: (d) => itemsTotal(d, PHQ_ITEMS.map((i) => i.key)) },
    { key: 'severity', section: 'result', format: 'text', label: L('Sévérité de la dépression', 'Depression severity', 'شدة الاكتئاب'),
      options: severityOptions(['MINIMAL', 'MILD', 'MODERATE', 'MOD_SEVERE', 'SEVERE']), compute: (d) => phq9Severity(d.phq9) },
  ],
  flags: [
    { key: 'suicide', level: 'danger', label: L('Idées de mort ou d\'automutilation (item 9) : évaluer le risque suicidaire aujourd\'hui', 'Thoughts of death or self-harm (item 9): assess suicide risk today', 'أفكار الموت أو إيذاء النفس: تقييم خطر الانتحار اليوم'),
      when: (d) => Number(d.item9) > 0 },
    { key: 'severe', level: 'warning', label: L('Dépression modérément sévère à sévère : traitement actif', 'Moderately severe to severe depression: active treatment', 'اكتئاب متوسط الشدة أو شديد: علاج فعال'),
      when: (d) => d.severity === 'MOD_SEVERE' || d.severity === 'SEVERE' },
  ],
  charts: [{ field: 'phq9', normal: { max: 4 } }],
  summary: ['phq9', 'severity', 'item9'],
};

// ─── GAD-7 ────────────────────────────────────────────────────────────────

const GAD_ITEMS = [
  q('item1', L('Nervosité, anxiété ou tension', 'Feeling nervous, anxious or on edge', 'الشعور بالعصبية أو القلق أو التوتر')),
  q('item2', L('Incapacité à arrêter de s\'inquiéter ou à contrôler ses inquiétudes', 'Not being able to stop or control worrying', 'عدم القدرة على إيقاف القلق أو التحكم فيه')),
  q('item3', L('Inquiétudes excessives à propos de tout et de rien', 'Worrying too much about different things', 'القلق المفرط بشأن أمور مختلفة')),
  q('item4', L('Difficulté à se détendre', 'Trouble relaxing', 'صعوبة الاسترخاء')),
  q('item5', L('Agitation telle qu\'il est difficile de tenir en place', 'So restless that it is hard to sit still', 'تململ يصعب معه البقاء ساكنًا')),
  q('item6', L('Contrarié ou irritable facilement', 'Easily annoyed or irritable', 'الانزعاج أو الغضب بسهولة')),
  q('item7', L('Peur que quelque chose d\'épouvantable puisse arriver', 'Feeling afraid as if something awful might happen', 'الخوف من حدوث شيء فظيع')),
];

export function gad7Severity(total: number | null): string | null {
  if (!isNum(total)) return null;
  if (total <= 4) return 'MINIMAL';
  if (total <= 9) return 'MILD';
  if (total <= 14) return 'MODERATE';
  return 'SEVERE';
}

const GAD7: RecordTypeDef = {
  key: 'GAD7',
  module: 'MENTAL',
  label: L('Anxiété (GAD-7)', 'Anxiety (GAD-7)', 'القلق (GAD-7)'),
  sections: { items: S.weeks2, result: S.result, notes: S.notes },
  fields: [...GAD_ITEMS, ...conclusionFields()],
  computed: [
    { key: 'gad7', section: 'result', label: L('Score GAD-7 (/21)', 'GAD-7 score (/21)', 'نتيجة GAD-7 (/21)'), compute: (d) => itemsTotal(d, GAD_ITEMS.map((i) => i.key)) },
    { key: 'severity', section: 'result', format: 'text', label: L('Sévérité de l\'anxiété', 'Anxiety severity', 'شدة القلق'),
      options: severityOptions(['MINIMAL', 'MILD', 'MODERATE', 'SEVERE']), compute: (d) => gad7Severity(d.gad7) },
  ],
  flags: [
    { key: 'likely', level: 'warning', label: L('Score ≥ 10 : trouble anxieux probable', 'Score ≥ 10: likely anxiety disorder', 'النتيجة ≥ 10: اضطراب قلق محتمل'), when: (d) => isNum(d.gad7) && d.gad7 >= 10 },
  ],
  charts: [{ field: 'gad7', normal: { max: 4 } }],
  summary: ['gad7', 'severity'],
};

// ─── Suicide risk assessment ──────────────────────────────────────────────

export function suicideRisk(d: Record<string, any>): string | null {
  if (!d.ideation) return null;
  const history = d.previousAttempt === true || d.selfHarm === true;
  if (d.ideation === 'PLAN' || d.ideation === 'INTENT' || (d.ideation === 'ACTIVE' && (history || d.meansAccess === true))) return 'HIGH';
  if (d.ideation === 'ACTIVE' || (d.ideation === 'PASSIVE' && history)) return 'MODERATE';
  return 'LOW';
}

const RISK_ASSESSMENT: RecordTypeDef = {
  key: 'RISK_ASSESSMENT',
  module: 'MENTAL',
  label: L('Évaluation du risque suicidaire', 'Suicide risk assessment', 'تقييم خطر الانتحار'),
  sections: { ideas: S.ideas, factors: S.factors, result: S.result, notes: S.notes },
  fields: [
    { key: 'ideation', section: 'ideas', type: 'select', required: true, label: L('Idées suicidaires', 'Suicidal thoughts', 'أفكار انتحارية'), options: [
      opt('NONE', 'Aucune', 'None', 'لا يوجد'),
      opt('PASSIVE', 'Idées de mort passives (« ne plus se réveiller »)', 'Passive wish to be dead', 'تمني الموت بشكل سلبي'),
      opt('ACTIVE', 'Idées actives, sans scénario', 'Active thoughts, no plan', 'أفكار فعلية دون خطة'),
      opt('PLAN', 'Scénario élaboré', 'Has a plan', 'لديه خطة'),
      opt('INTENT', 'Intention de passer à l\'acte', 'Intends to act', 'نية التنفيذ'),
    ] },
    { key: 'previousAttempt', section: 'factors', type: 'boolean', carry: true, label: L('Tentative de suicide antérieure', 'Previous suicide attempt', 'محاولة انتحار سابقة') },
    { key: 'selfHarm', section: 'factors', type: 'boolean', label: L('Automutilations récentes', 'Recent self-harm', 'إيذاء النفس مؤخرًا') },
    { key: 'meansAccess', section: 'factors', type: 'boolean', label: L('Accès à un moyen létal (médicaments, arme…)', 'Access to lethal means (medicines, weapon…)', 'الوصول إلى وسيلة قاتلة') },
    { key: 'riskFactors', section: 'factors', type: 'multi', label: L('Facteurs de risque', 'Risk factors', 'عوامل الخطر'), options: [
      opt('DEPRESSION', 'Dépression sévère', 'Severe depression', 'اكتئاب شديد'),
      opt('SUBSTANCE', 'Alcool / toxiques', 'Alcohol / drugs', 'الكحول / المخدرات'),
      opt('PSYCHOSIS', 'Symptômes psychotiques', 'Psychotic symptoms', 'أعراض ذهانية'),
      opt('ISOLATION', 'Isolement', 'Isolation', 'العزلة'),
      opt('LOSS', 'Perte ou crise récente', 'Recent loss or crisis', 'فقدان أو أزمة حديثة'),
      opt('PAIN', 'Douleur ou maladie chronique', 'Chronic pain or illness', 'ألم أو مرض مزمن'),
      opt('FAMILY', 'Suicide dans la famille', 'Suicide in the family', 'انتحار في العائلة'),
    ] },
    { key: 'protective', section: 'factors', type: 'multi', label: L('Facteurs de protection', 'Protective factors', 'عوامل الحماية'), options: [
      opt('FAMILY', 'Soutien familial', 'Family support', 'دعم عائلي'),
      opt('CHILDREN', 'Enfants à charge', 'Children at home', 'أطفال في رعايته'),
      opt('FAITH', 'Convictions religieuses', 'Faith', 'قناعات دينية'),
      opt('CARE', 'Lien thérapeutique, suivi régulier', 'Good link with care', 'متابعة منتظمة'),
      opt('FUTURE', 'Projets d\'avenir', 'Plans for the future', 'مشاريع مستقبلية'),
    ] },
    { key: 'action', section: 'result', type: 'select', label: L('Décision', 'Decision', 'القرار'), options: [
      opt('FOLLOWUP', 'Suivi ambulatoire habituel', 'Usual follow-up', 'متابعة عادية'),
      opt('CLOSE', 'Suivi rapproché + plan de sécurité', 'Close follow-up + safety plan', 'متابعة لصيقة مع خطة أمان'),
      opt('EMERGENCY', 'Orientation aux urgences psychiatriques', 'Sent to psychiatric emergency', 'إحالة إلى طوارئ الطب النفسي'),
      opt('ADMISSION', 'Hospitalisation', 'Admitted', 'استشفاء'),
    ] },
    ...conclusionFields(),
  ],
  computed: [
    { key: 'risk', section: 'result', format: 'text', label: L('Niveau de risque (indicatif)', 'Risk level (guide only)', 'مستوى الخطر (استرشادي)'), options: [
      opt('LOW', 'Faible', 'Low', 'منخفض'), opt('MODERATE', 'Modéré', 'Moderate', 'متوسط'), opt('HIGH', 'Élevé', 'High', 'مرتفع'),
    ], compute: (d) => suicideRisk(d) },
  ],
  flags: [
    { key: 'high', level: 'danger', label: L('Risque élevé : ne pas laisser seul, orientation urgente', 'High risk: do not leave alone, urgent referral', 'خطر مرتفع: عدم تركه وحيدًا وإحالة عاجلة'), when: (d) => d.risk === 'HIGH' },
    { key: 'means', level: 'warning', label: L('Restreindre l\'accès aux moyens létaux', 'Restrict access to lethal means', 'تقييد الوصول إلى الوسائل القاتلة'), when: (d) => d.meansAccess === true && d.ideation !== 'NONE' },
    { key: 'moderate', level: 'warning', label: L('Risque modéré : plan de sécurité, revoir rapidement', 'Moderate risk: safety plan, see again soon', 'خطر متوسط: خطة أمان ومراجعة قريبة'), when: (d) => d.risk === 'MODERATE' },
  ],
  summary: ['ideation', 'risk', 'action'],
};

// ─── Session notes (confidential) ─────────────────────────────────────────

const SESSION_NOTE: RecordTypeDef = {
  key: 'SESSION_NOTE',
  module: 'MENTAL',
  confidential: true,
  label: L('Notes de séance (confidentielles)', 'Session notes (confidential)', 'ملاحظات الجلسة (سرية)'),
  sections: { session: S.session, notes: L('Notes', 'Notes', 'ملاحظات') },
  fields: [
    { key: 'format', section: 'session', type: 'select', label: L('Type de séance', 'Session type', 'نوع الجلسة'), options: [
      opt('INDIVIDUAL', 'Individuelle', 'Individual', 'فردية'),
      opt('COUPLE', 'Couple', 'Couple', 'زوجية'),
      opt('FAMILY', 'Familiale', 'Family', 'عائلية'),
      opt('GROUP', 'Groupe', 'Group', 'جماعية'),
      opt('PARENT', 'Parents (enfant suivi)', 'Parents (child patient)', 'الوالدان (طفل متابع)'),
    ] },
    { key: 'approach', section: 'session', type: 'select', carry: true, label: L('Approche', 'Approach', 'المقاربة'), options: [
      opt('CBT', 'Thérapie cognitivo-comportementale', 'Cognitive behavioural therapy', 'العلاج المعرفي السلوكي'),
      opt('PSYCHODYNAMIC', 'Psychodynamique', 'Psychodynamic', 'ديناميكي نفسي'),
      opt('SYSTEMIC', 'Systémique', 'Systemic', 'نسقي'),
      opt('SUPPORTIVE', 'Soutien', 'Supportive', 'داعم'),
      opt('EMDR', 'EMDR', 'EMDR', 'EMDR'),
      opt('OTHER', 'Autre', 'Other', 'أخرى'),
    ] },
    { key: 'sessionNumber', section: 'session', type: 'number', min: 1, max: 500, decimals: 0, label: L('Séance n°', 'Session no.', 'رقم الجلسة') },
    { key: 'mood', section: 'session', type: 'number', min: 0, max: 10, decimals: 0, label: L('Humeur ressentie (0-10)', 'Mood today (0-10)', 'المزاج اليوم (0-10)') },
    { key: 'themes', section: 'notes', type: 'text', maxLength: 300, label: L('Thèmes abordés', 'Topics', 'المواضيع') },
    { key: 'notes', section: 'notes', type: 'text', multiline: true, maxLength: 6000, required: true, label: L('Notes', 'Notes', 'ملاحظات') },
    { key: 'homework', section: 'notes', type: 'text', multiline: true, maxLength: 1000, label: L('Tâches entre les séances', 'Between-session tasks', 'مهام بين الجلسات') },
    { key: 'nextSteps', section: 'notes', type: 'text', maxLength: 400, label: L('Prochaine séance', 'Next session', 'الجلسة القادمة') },
  ],
  charts: [{ field: 'mood' }],
  summary: ['sessionNumber', 'themes', 'mood'],
};

export const MENTAL_RECORD_TYPES: RecordTypeDef[] = [PHQ9, GAD7, RISK_ASSESSMENT, SESSION_NOTE];
