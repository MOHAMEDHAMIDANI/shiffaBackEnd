/**
 * Surgery (module SURGERY: every surgical specialty and anaesthesia): pre-op
 * assessment, operative report (printable) and post-op follow-up.
 *
 * References (check before relying on them):
 * - ASA physical status I–VI (E = emergency).
 * - Revised Cardiac Risk Index (Lee): 6 items, 1 point each; 0 → ~3.9 %, 1 →
 *   ~6 %, 2 → ~10.1 %, ≥ 3 → ~15 % major cardiac events (updated estimates).
 * - STOP-BANG (sleep apnoea): ≥ 3 intermediate, ≥ 5 high risk.
 * - Clavien-Dindo grades of complications: I, II, IIIa, IIIb, IVa, IVb, V.
 */
import { daysBetween } from './engine';
import { L, opt, conclusionFields } from './helpers';
import type { RecordTypeDef } from './types';

const S = {
  procedure: L('Intervention prévue', 'Planned operation', 'العملية المقررة'),
  risk: L('Évaluation du risque', 'Risk assessment', 'تقييم الخطر'),
  airway: L('Voies aériennes et apnée du sommeil', 'Airway and sleep apnoea', 'مجرى الهواء وانقطاع النفس'),
  meds: L('Traitements et consignes', 'Medicines and instructions', 'الأدوية والتعليمات'),
  op: L('Intervention', 'Operation', 'العملية'),
  team: L('Anesthésie', 'Anaesthesia', 'التخدير'),
  report: L('Compte rendu', 'Report', 'التقرير'),
  after: L('Suites', 'Afterwards', 'ما بعد العملية'),
  exam: L('Examen', 'Exam', 'الفحص'),
  notes: L('Conclusion', 'Conclusion', 'الخلاصة'),
};

const ASA = [
  opt('1', 'ASA 1 · Patient en bonne santé', 'ASA 1 · Healthy', 'ASA 1 · سليم'),
  opt('2', 'ASA 2 · Maladie systémique légère', 'ASA 2 · Mild systemic disease', 'ASA 2 · مرض جهازي خفيف'),
  opt('3', 'ASA 3 · Maladie systémique sévère', 'ASA 3 · Severe systemic disease', 'ASA 3 · مرض جهازي شديد'),
  opt('4', 'ASA 4 · Menace vitale permanente', 'ASA 4 · Constant threat to life', 'ASA 4 · تهديد دائم للحياة'),
  opt('5', 'ASA 5 · Moribond', 'ASA 5 · Moribund', 'ASA 5 · محتضر'),
];

const RCRI = [
  opt('HIGH_RISK_SURGERY', 'Chirurgie à haut risque (intrapéritonéale, intrathoracique, vasculaire sus-inguinale)', 'High-risk surgery (abdominal, chest, major vascular)', 'جراحة عالية الخطورة'),
  opt('ISCHAEMIC_HEART', 'Cardiopathie ischémique', 'Coronary heart disease', 'مرض القلب الإقفاري'),
  opt('HEART_FAILURE', 'Insuffisance cardiaque', 'Heart failure', 'قصور القلب'),
  opt('STROKE', 'AVC / AIT', 'Stroke / TIA', 'سكتة دماغية'),
  opt('INSULIN', 'Diabète sous insuline', 'Diabetes on insulin', 'سكري بالأنسولين'),
  opt('CREATININE', 'Créatinine > 20 mg/L', 'Creatinine > 20 mg/L', 'كرياتينين > 20 ملغ/ل'),
];
const STOPBANG = [
  opt('SNORING', 'Ronflements forts', 'Loud snoring', 'شخير قوي'),
  opt('TIRED', 'Fatigue / somnolence diurne', 'Daytime tiredness', 'تعب نهاري'),
  opt('OBSERVED', 'Apnées observées', 'Observed apnoeas', 'انقطاع نفس ملاحظ'),
  opt('PRESSURE', 'HTA traitée', 'Treated high blood pressure', 'ضغط معالج'),
  opt('BMI', 'IMC > 35', 'BMI > 35', 'مؤشر الكتلة > 35'),
  opt('AGE', 'Âge > 50 ans', 'Age > 50', 'العمر > 50'),
  opt('NECK', 'Tour de cou > 40 cm', 'Neck > 40 cm', 'محيط الرقبة > 40 سم'),
  opt('MALE', 'Sexe masculin', 'Male', 'ذكر'),
];

const PREOP_ASSESSMENT: RecordTypeDef = {
  key: 'PREOP_ASSESSMENT',
  module: 'SURGERY',
  label: L('Consultation pré-opératoire', 'Pre-op assessment', 'تقييم ما قبل العملية'),
  sections: { procedure: S.procedure, risk: S.risk, airway: S.airway, meds: S.meds, notes: S.notes },
  fields: [
    { key: 'procedure', section: 'procedure', type: 'text', required: true, maxLength: 200, label: L('Intervention', 'Operation', 'العملية') },
    { key: 'plannedDate', section: 'procedure', type: 'date', label: L('Date prévue', 'Planned date', 'التاريخ المقرر') },
    { key: 'urgency', section: 'procedure', type: 'select', label: L('Caractère', 'Urgency', 'الطابع'), options: [
      opt('ELECTIVE', 'Programmée', 'Planned', 'مبرمجة'), opt('URGENT', 'Urgente', 'Urgent', 'عاجلة'), opt('EMERGENCY', 'Urgence immédiate', 'Emergency', 'طارئة'),
    ] },
    { key: 'asa', section: 'risk', type: 'select', required: true, options: ASA, label: L('Score ASA', 'ASA grade', 'درجة ASA') },
    { key: 'rcri', section: 'risk', type: 'multi', options: RCRI, label: L('Critères de Lee (risque cardiaque)', 'Lee criteria (heart risk)', 'معايير لي (خطر القلب)') },
    { key: 'functionalCapacity', section: 'risk', type: 'select', label: L('Capacité fonctionnelle', 'Exercise capacity', 'القدرة الوظيفية'), options: [
      opt('GOOD', 'Monte 2 étages sans s\'arrêter (≥ 4 MET)', 'Climbs 2 flights without stopping (≥ 4 METs)', 'يصعد طابقين دون توقف'), opt('POOR', 'Moins de 4 MET', 'Less than 4 METs', 'أقل من 4 MET'), opt('UNKNOWN', 'Non évaluable', 'Cannot tell', 'غير قابل للتقييم'),
    ] },
    { key: 'mallampati', section: 'airway', type: 'select', label: L('Mallampati', 'Mallampati', 'مالامباتي'), options: ['1', '2', '3', '4'].map((n) => opt(n, `Classe ${n}`, `Class ${n}`, `الدرجة ${n}`)) },
    { key: 'difficultAirway', section: 'airway', type: 'boolean', label: L('Critères d\'intubation difficile', 'Difficult airway signs', 'علامات صعوبة التنبيب') },
    { key: 'stopBang', section: 'airway', type: 'multi', options: STOPBANG, label: L('STOP-BANG', 'STOP-BANG', 'STOP-BANG') },
    { key: 'allergies', section: 'meds', type: 'text', maxLength: 200, carry: true, label: L('Allergies', 'Allergies', 'الحساسية'), hint: L('Latex, antibiotiques, curares…', 'Latex, antibiotics, muscle relaxants…', 'اللاتكس، المضادات الحيوية…') },
    { key: 'anticoagulant', section: 'meds', type: 'select', carry: true, label: L('Anticoagulant / antiagrégant', 'Blood thinner', 'مميع الدم'), options: [
      opt('NONE', 'Aucun', 'None', 'لا يوجد'), opt('ASPIRIN', 'Aspirine', 'Aspirin', 'أسبرين'), opt('CLOPIDOGREL', 'Clopidogrel / ticagrélor', 'Clopidogrel / ticagrelor', 'كلوبيدوغريل'),
      opt('AVK', 'Antivitamine K', 'Warfarin-type', 'مضاد فيتامين K'), opt('DOAC', 'AOD (apixaban, rivaroxaban…)', 'DOAC (apixaban, rivaroxaban…)', 'مضادات التخثر الفموية المباشرة'), opt('HEPARIN', 'Héparine', 'Heparin', 'هيبارين'),
    ] },
    { key: 'instructions', section: 'meds', type: 'text', multiline: true, maxLength: 1000, label: L('Consignes (arrêt des traitements, jeûne, douche…)', 'Instructions (medicines to stop, fasting, shower…)', 'التعليمات (إيقاف الأدوية، الصيام…)') },
    { key: 'anaesthesiaPlan', section: 'meds', type: 'select', label: L('Anesthésie prévue', 'Planned anaesthesia', 'التخدير المقرر'), options: [
      opt('GENERAL', 'Générale', 'General', 'عام'), opt('SPINAL', 'Rachianesthésie / péridurale', 'Spinal / epidural', 'نخاعي / فوق الجافية'), opt('REGIONAL', 'Locorégionale', 'Nerve block', 'إحصار عصبي'), opt('LOCAL', 'Locale / sédation', 'Local / sedation', 'موضعي / تهدئة'),
    ] },
    { key: 'fit', section: 'notes', type: 'select', required: true, label: L('Avis', 'Decision', 'الرأي'), options: [
      opt('FIT', 'Apte', 'Fit for surgery', 'مؤهل'), opt('FIT_CONDITIONS', 'Apte sous conditions', 'Fit with conditions', 'مؤهل بشروط'), opt('POSTPONE', 'À différer (bilan complémentaire)', 'Postpone (more tests)', 'التأجيل (فحوص إضافية)'), opt('UNFIT', 'Contre-indication', 'Not fit', 'غير مؤهل'),
    ] },
    ...conclusionFields(),
  ],
  computed: [
    { key: 'rcriScore', section: 'risk', label: L('Score de Lee', 'Lee score (RCRI)', 'نتيجة لي'), compute: (d) => (Array.isArray(d.rcri) ? d.rcri.length : 0) },
    { key: 'stopBangScore', section: 'airway', label: L('STOP-BANG (/8)', 'STOP-BANG (/8)', 'STOP-BANG (/8)'), compute: (d) => (Array.isArray(d.stopBang) ? d.stopBang.length : null) },
  ],
  flags: [
    { key: 'cardiac', level: 'warning', label: L('Lee ≥ 2 et capacité < 4 MET : avis cardiologique avant chirurgie', 'Lee ≥ 2 and < 4 METs: cardiology opinion first', 'لي ≥ 2 وقدرة ضعيفة: رأي قلبي أولًا'),
      when: (d) => (d.rcriScore ?? 0) >= 2 && d.functionalCapacity !== 'GOOD' },
    { key: 'airway', level: 'warning', label: L('Intubation difficile prévisible', 'Difficult airway expected', 'صعوبة تنبيب متوقعة'), when: (d) => d.difficultAirway === true || ['3', '4'].includes(d.mallampati) },
    { key: 'osa', level: 'info', label: L('STOP-BANG ≥ 5 : apnée du sommeil probable', 'STOP-BANG ≥ 5: likely sleep apnoea', 'STOP-BANG ≥ 5: انقطاع نفس محتمل'), when: (d) => (d.stopBangScore ?? 0) >= 5 },
    { key: 'anticoagulant', level: 'warning', label: L('Anticoagulant : protocole d\'arrêt / relais à préciser', 'Blood thinner: plan when to stop / bridge', 'مميع الدم: تحديد خطة الإيقاف'),
      when: (d) => ['AVK', 'DOAC', 'CLOPIDOGREL', 'HEPARIN'].includes(d.anticoagulant) && !d.instructions },
    { key: 'asa', level: 'info', label: L('ASA ≥ 3 : surveillance post-opératoire renforcée', 'ASA ≥ 3: closer monitoring after surgery', 'ASA ≥ 3: مراقبة مشددة بعد العملية'), when: (d) => Number(d.asa) >= 3 },
  ],
  summary: ['procedure', 'asa', 'rcriScore', 'fit'],
};

// ─── Operative report ─────────────────────────────────────────────────────

const OPERATIVE_REPORT: RecordTypeDef = {
  key: 'OPERATIVE_REPORT',
  module: 'SURGERY',
  printable: true,
  attachments: true,
  label: L('Compte rendu opératoire', 'Operative report', 'تقرير العملية'),
  sections: { op: S.op, team: S.team, report: S.report, after: S.after },
  fields: [
    { key: 'procedure', section: 'op', type: 'text', required: true, maxLength: 200, label: L('Intervention réalisée', 'Operation performed', 'العملية المنجزة') },
    { key: 'indication', section: 'op', type: 'text', maxLength: 300, label: L('Indication', 'Reason', 'السبب') },
    { key: 'urgency', section: 'op', type: 'select', label: L('Caractère', 'Urgency', 'الطابع'), options: [
      opt('ELECTIVE', 'Programmée', 'Planned', 'مبرمجة'), opt('URGENT', 'Urgente', 'Urgent', 'عاجلة'), opt('EMERGENCY', 'Urgence immédiate', 'Emergency', 'طارئة'),
    ] },
    { key: 'approach', section: 'op', type: 'select', label: L('Voie d\'abord', 'Approach', 'طريقة الدخول'), options: [
      opt('OPEN', 'Chirurgie ouverte', 'Open', 'جراحة مفتوحة'), opt('LAPAROSCOPY', 'Cœlioscopie', 'Keyhole (laparoscopy)', 'بالمنظار'), opt('CONVERTED', 'Cœlioscopie convertie', 'Converted to open', 'منظار تحول إلى مفتوح'),
      opt('ENDOSCOPIC', 'Endoscopique', 'Endoscopic', 'تنظيري'), opt('PERCUTANEOUS', 'Percutanée', 'Through the skin', 'عبر الجلد'), opt('ROBOTIC', 'Robot-assistée', 'Robotic', 'بالروبوت'),
    ] },
    { key: 'assistants', section: 'op', type: 'text', maxLength: 200, label: L('Aides opératoires', 'Assistants', 'المساعدون') },
    { key: 'anaesthesia', section: 'team', type: 'select', label: L('Anesthésie', 'Anaesthesia', 'التخدير'), options: [
      opt('GENERAL', 'Générale', 'General', 'عام'), opt('SPINAL', 'Rachianesthésie / péridurale', 'Spinal / epidural', 'نخاعي / فوق الجافية'), opt('REGIONAL', 'Locorégionale', 'Nerve block', 'إحصار عصبي'), opt('LOCAL', 'Locale / sédation', 'Local / sedation', 'موضعي / تهدئة'),
    ] },
    { key: 'anaesthetist', section: 'team', type: 'text', maxLength: 120, label: L('Anesthésiste', 'Anaesthetist', 'طبيب التخدير') },
    { key: 'duration', section: 'team', type: 'number', unit: 'min', min: 1, max: 1440, decimals: 0, label: L('Durée', 'Duration', 'المدة') },
    { key: 'antibiotic', section: 'team', type: 'text', maxLength: 100, label: L('Antibioprophylaxie', 'Antibiotic prophylaxis', 'المضاد الحيوي الوقائي') },
    { key: 'findings', section: 'report', type: 'text', multiline: true, maxLength: 2000, label: L('Constatations', 'Findings', 'الملاحظات') },
    { key: 'description', section: 'report', type: 'text', multiline: true, maxLength: 6000, required: true, label: L('Description de l\'intervention', 'What was done', 'وصف العملية') },
    { key: 'bloodLoss', section: 'report', type: 'number', unit: 'mL', min: 0, max: 20000, decimals: 0, label: L('Pertes sanguines', 'Blood loss', 'فقدان الدم') },
    { key: 'transfusion', section: 'report', type: 'boolean', label: L('Transfusion', 'Transfusion', 'نقل الدم') },
    { key: 'specimens', section: 'report', type: 'text', maxLength: 300, label: L('Pièces envoyées en anatomopathologie', 'Specimens sent to pathology', 'العينات المرسلة للتشريح') },
    { key: 'drains', section: 'report', type: 'text', maxLength: 200, label: L('Drainage', 'Drains', 'التصريف') },
    { key: 'intraopComplications', section: 'report', type: 'text', maxLength: 500, label: L('Incidents per-opératoires', 'Problems during surgery', 'مشاكل أثناء العملية') },
    { key: 'postopOrders', section: 'after', type: 'text', multiline: true, maxLength: 2000, label: L('Prescriptions post-opératoires', 'Post-op orders', 'تعليمات ما بعد العملية') },
    { key: 'thromboprophylaxis', section: 'after', type: 'text', maxLength: 200, label: L('Prévention de la thrombose', 'Blood clot prevention', 'الوقاية من التخثر') },
    { key: 'followUp', section: 'after', type: 'text', maxLength: 300, label: L('Suivi (ablation des fils, consultation)', 'Follow-up (stitches out, visit)', 'المتابعة (إزالة الغرز، الزيارة)') },
  ],
  flags: [
    { key: 'transfusion', level: 'warning', label: L('Transfusion per-opératoire', 'Transfusion during surgery', 'نقل دم أثناء العملية'), when: (d) => d.transfusion === true },
    { key: 'bleeding', level: 'warning', label: L('Pertes sanguines > 1 L', 'Blood loss > 1 L', 'فقدان دم > 1 لتر'), when: (d) => (d.bloodLoss ?? 0) > 1000 },
    { key: 'specimens', level: 'info', label: L('Résultat anatomopathologique à récupérer', 'Pathology result to follow up', 'متابعة نتيجة التشريح المرضي'), when: (d) => !!d.specimens },
  ],
  summary: ['procedure', 'approach', 'duration', 'bloodLoss'],
};

// ─── Post-op follow-up ────────────────────────────────────────────────────

const POSTOP_FOLLOWUP: RecordTypeDef = {
  key: 'POSTOP_FOLLOWUP',
  module: 'SURGERY',
  label: L('Suivi post-opératoire', 'Post-op check', 'متابعة ما بعد العملية'),
  sections: { op: S.op, exam: S.exam, notes: S.notes },
  fields: [
    { key: 'procedure', section: 'op', type: 'text', carry: true, maxLength: 200, label: L('Intervention', 'Operation', 'العملية') },
    { key: 'surgeryDate', section: 'op', type: 'date', carry: true, required: true, label: L('Date de l\'intervention', 'Date of surgery', 'تاريخ العملية') },
    { key: 'pain', section: 'exam', type: 'number', min: 0, max: 10, decimals: 0, label: L('Douleur (EVA 0-10)', 'Pain (0-10)', 'الألم (0-10)') },
    { key: 'temperature', section: 'exam', type: 'number', unit: '°C', min: 33, max: 43, decimals: 1, label: L('Température', 'Temperature', 'الحرارة') },
    { key: 'wound', section: 'exam', type: 'select', label: L('Cicatrice', 'Wound', 'الجرح'), options: [
      opt('NORMAL', 'Propre, bien cicatrisée', 'Clean, healing well', 'نظيف'), opt('INFLAMED', 'Inflammatoire', 'Red, inflamed', 'ملتهب'), opt('DISCHARGE', 'Écoulement / abcès', 'Discharge / abscess', 'إفرازات / خراج'),
      opt('DEHISCENCE', 'Désunion', 'Wound opened', 'تفكك الجرح'), opt('HAEMATOMA', 'Hématome', 'Bruise / haematoma', 'ورم دموي'),
    ] },
    { key: 'stitches', section: 'exam', type: 'select', label: L('Fils / agrafes', 'Stitches / staples', 'الغرز / الدبابيس'), options: [
      opt('IN_PLACE', 'En place', 'Still in', 'في مكانها'), opt('REMOVED', 'Retirés ce jour', 'Removed today', 'أزيلت اليوم'), opt('ABSORBABLE', 'Résorbables', 'Dissolving', 'قابلة للامتصاص'),
    ] },
    { key: 'transit', section: 'exam', type: 'select', label: L('Transit', 'Bowels', 'العبور المعوي'), options: [
      opt('NORMAL', 'Repris', 'Working', 'عاد'), opt('DELAYED', 'Non repris', 'Not yet', 'لم يعد بعد'), opt('NA', 'Sans objet', 'Not applicable', 'لا ينطبق'),
    ] },
    { key: 'complications', section: 'exam', type: 'multi', label: L('Complications', 'Complications', 'المضاعفات'), options: [
      opt('INFECTION', 'Infection du site', 'Wound infection', 'عدوى الجرح'), opt('BLEEDING', 'Saignement', 'Bleeding', 'نزيف'), opt('DVT', 'Phlébite / embolie', 'Blood clot', 'جلطة'),
      opt('PNEUMONIA', 'Pneumopathie', 'Chest infection', 'التهاب رئوي'), opt('URINARY', 'Infection urinaire / rétention', 'Urine infection / retention', 'عدوى بولية'), opt('LEAK', 'Fistule / lâchage', 'Leak', 'تسرب'), opt('ILEUS', 'Iléus', 'Bowel not working', 'انسداد معوي'),
    ] },
    { key: 'clavien', section: 'exam', type: 'select', label: L('Gravité (Clavien-Dindo)', 'Severity (Clavien-Dindo)', 'الشدة (كلافيان-ديندو)'), showIf: { field: 'complications', in: ['INFECTION', 'BLEEDING', 'DVT', 'PNEUMONIA', 'URINARY', 'LEAK', 'ILEUS'] }, options: [
      opt('I', 'I · Sans traitement spécifique', 'I · No specific treatment', 'I · بدون علاج خاص'),
      opt('II', 'II · Traitement médical', 'II · Medicines', 'II · علاج دوائي'),
      opt('IIIA', 'IIIa · Geste sans anesthésie générale', 'IIIa · Procedure, no general anaesthetic', 'IIIa · إجراء دون تخدير عام'),
      opt('IIIB', 'IIIb · Reprise sous anesthésie générale', 'IIIb · Re-operation, general anaesthetic', 'IIIb · إعادة جراحة بتخدير عام'),
      opt('IVA', 'IVa · Défaillance d\'un organe (réanimation)', 'IVa · One organ failing (ICU)', 'IVa · فشل عضو واحد'),
      opt('IVB', 'IVb · Défaillance multiviscérale', 'IVb · Several organs failing', 'IVb · فشل عدة أعضاء'),
      opt('V', 'V · Décès', 'V · Death', 'V · وفاة'),
    ] },
    ...conclusionFields(),
  ],
  computed: [
    { key: 'postopDay', section: 'op', label: L('Jour post-opératoire', 'Day after surgery', 'اليوم بعد العملية'),
      compute: (d, ctx) => (d.surgeryDate ? daysBetween(d.surgeryDate, ctx.recordedOn) : null) },
  ],
  flags: [
    { key: 'severe', level: 'danger', label: L('Complication grave (Clavien ≥ III)', 'Serious complication (Clavien ≥ III)', 'مضاعفة خطيرة'), when: (d) => ['IIIA', 'IIIB', 'IVA', 'IVB', 'V'].includes(d.clavien) },
    { key: 'fever', level: 'warning', label: L('Fièvre post-opératoire : rechercher une infection', 'Fever after surgery: look for infection', 'حمى بعد العملية: البحث عن عدوى'), when: (d) => (d.temperature ?? 0) >= 38.5 && (d.postopDay ?? 0) >= 2 },
    { key: 'wound', level: 'warning', label: L('Problème de cicatrice', 'Wound problem', 'مشكلة في الجرح'), when: (d) => ['DISCHARGE', 'DEHISCENCE'].includes(d.wound) },
    { key: 'leak', level: 'danger', label: L('Suspicion de fistule / lâchage', 'Possible leak', 'احتمال تسرب'), when: (d) => (d.complications ?? []).includes('LEAK') },
  ],
  charts: [{ field: 'pain' }],
  summary: ['procedure', 'postopDay', 'wound', 'clavien'],
  normal: {
    wound: 'NORMAL',
    transit: 'NORMAL',
    conclusion: L('Suites opératoires simples.', 'Uneventful recovery.', 'تعافٍ دون مضاعفات.'),
  },
};

export const SURGERY_RECORD_TYPES: RecordTypeDef[] = [PREOP_ASSESSMENT, OPERATIVE_REPORT, POSTOP_FOLLOWUP];
