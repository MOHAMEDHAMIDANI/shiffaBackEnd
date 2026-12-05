/**
 * Ophthalmology and orthoptics (module EYE): eye exam, refraction (glasses
 * prescription, printable) and glaucoma follow-up. Every eye value is a
 * right / left pair.
 *
 * References (check before relying on them):
 * - Intraocular pressure: normal ≤ 21 mmHg; ≥ 5 mmHg between the eyes is suspicious.
 * - Cup/disc ratio ≥ 0.6, or ≥ 0.2 between the eyes, suggests glaucoma.
 * - Distance acuity in Monoyer tenths (10/10 = 1.0); ≤ 3/10 with correction
 *   in the better eye = low vision (WHO category 1 threshold).
 * - Spherical equivalent = sphere + cylinder / 2; high myopia ≤ −6 D.
 */
import { L, opt, conclusionFields, isNum } from './helpers';
import type { L3, RecordTypeDef } from './types';

const EYES: { right: L3; left: L3 } = {
  right: L('Œil droit (OD)', 'Right eye (OD)', 'العين اليمنى'),
  left: L('Œil gauche (OG)', 'Left eye (OS)', 'العين اليسرى'),
};

type Pair = { right?: any; left?: any } | undefined;
const both = (v: Pair): any[] => [v?.right, v?.left];
const nums = (v: Pair): number[] => both(v).filter(isNum);
const anyOf = (v: Pair, test: (x: number) => boolean) => nums(v).some(test);
const gap = (v: Pair) => (isNum(v?.right) && isNum(v?.left) ? Math.abs(v!.right - v!.left) : 0);
const r3 = (n: number) => Math.round(n * 1000) / 1000;

/** Spherical equivalent of one eye (sphere + cylinder / 2). */
export function sphericalEquivalent(sphere?: number, cylinder?: number): number | null {
  if (!isNum(sphere)) return null;
  return r3(sphere + (isNum(cylinder) ? cylinder / 2 : 0));
}

const quarter = (x: number) => Math.abs(x * 4 - Math.round(x * 4)) < 1e-6;

const VA = { type: 'number' as const, unit: '/10', min: 0, max: 12, decimals: 0 };
const PARINAUD = ['1.5', '2', '3', '4', '5', '6', '8', '10', '14', '20', '>20'].map((p) => opt(`P${p}`, `P${p}`, `P${p}`, `P${p}`));

const S = {
  acuity: L('Acuité visuelle', 'Visual acuity', 'حدة البصر'),
  pressure: L('Tension oculaire', 'Eye pressure', 'ضغط العين'),
  anterior: L('Segment antérieur', 'Front of the eye', 'الجزء الأمامي'),
  fundus: L('Fond d\'œil', 'Back of the eye (fundus)', 'قاع العين'),
  diagnosis: L('Diagnostic', 'Diagnosis', 'التشخيص'),
  distance: L('Vision de loin', 'Distance', 'الرؤية البعيدة'),
  near: L('Vision de près', 'Near', 'الرؤية القريبة'),
  lenses: L('Verres', 'Lenses', 'العدسات'),
  treatment: L('Traitement', 'Treatment', 'العلاج'),
  structure: L('Champ visuel et OCT', 'Visual field and OCT', 'مجال الرؤية و OCT'),
  notes: L('Conclusion', 'Conclusion', 'الخلاصة'),
};

// ─── Eye exam ─────────────────────────────────────────────────────────────

const EYE_EXAM: RecordTypeDef = {
  key: 'EYE_EXAM',
  attachments: true,
  module: 'EYE',
  label: L('Examen ophtalmologique', 'Eye exam', 'فحص العيون'),
  sections: { acuity: S.acuity, pressure: S.pressure, anterior: S.anterior, fundus: S.fundus, diagnosis: S.diagnosis, notes: S.notes },
  fields: [
    { key: 'vaUncorrected', section: 'acuity', type: 'bilateral', sides: EYES, of: VA,
      label: L('De loin sans correction', 'Distance, without glasses', 'بعيد بدون تصحيح'),
      hint: L('En dixièmes (Monoyer). 0 = moins de 1/10 : compte les doigts, voit la main ou perçoit la lumière', 'In tenths (Monoyer). 0 = below 1/10: counts fingers, hand motion or light perception', 'بالأعشار. 0 = أقل من 1/10') },
    { key: 'vaCorrected', section: 'acuity', type: 'bilateral', sides: EYES, of: VA, label: L('De loin avec correction', 'Distance, with glasses', 'بعيد مع التصحيح') },
    { key: 'vaNear', section: 'acuity', type: 'bilateral', sides: EYES, of: { type: 'select', options: PARINAUD }, label: L('De près (Parinaud)', 'Near (Parinaud)', 'القراءة القريبة (باريناو)') },
    { key: 'iop', section: 'pressure', type: 'bilateral', sides: EYES, of: { type: 'number', unit: 'mmHg', min: 3, max: 80, decimals: 0 }, label: L('Pression intraoculaire', 'Intraocular pressure', 'ضغط العين الداخلي') },
    { key: 'iopMethod', section: 'pressure', type: 'select', carry: true, label: L('Méthode', 'Method', 'الطريقة'), options: [
      opt('APPLANATION', 'Aplanation', 'Applanation', 'التسطيح'),
      opt('AIR', 'Air pulsé', 'Air puff', 'نفخة الهواء'),
      opt('ICARE', 'Rebond (iCare)', 'Rebound (iCare)', 'الارتداد'),
    ] },
    { key: 'lens', section: 'anterior', type: 'bilateral', sides: EYES, label: L('Cristallin', 'Lens', 'العدسة'), of: { type: 'select', options: [
      opt('CLEAR', 'Clair', 'Clear', 'شفافة'),
      opt('EARLY_CATARACT', 'Cataracte débutante', 'Early cataract', 'ساد مبكر'),
      opt('CATARACT', 'Cataracte évoluée', 'Advanced cataract', 'ساد متقدم'),
      opt('PSEUDOPHAKIA', 'Implant (opéré)', 'Lens implant', 'عدسة مزروعة'),
      opt('APHAKIA', 'Aphaquie', 'Aphakia', 'انعدام العدسة'),
    ] } },
    { key: 'anteriorMarks', section: 'anterior', type: 'marks', drawing: 'eyeFront', label: L('Schéma du segment antérieur', 'Front of the eye drawing', 'رسم الجزء الأمامي') },
    { key: 'anterior', section: 'anterior', type: 'bilateral', sides: EYES, of: { type: 'text', maxLength: 300 }, label: L('Paupières, conjonctive, cornée, chambre antérieure', 'Lids, conjunctiva, cornea, anterior chamber', 'الجفون والملتحمة والقرنية') },
    { key: 'cdRatio', section: 'fundus', type: 'bilateral', sides: EYES, of: { type: 'number', min: 0, max: 1, decimals: 1 }, label: L('Rapport cup/disc', 'Cup/disc ratio', 'نسبة الحفرة إلى القرص') },
    { key: 'fundusMarks', section: 'fundus', type: 'marks', drawing: 'fundus', label: L("Schéma du fond d'œil", 'Fundus drawing', 'رسم قاع العين') },
    { key: 'fundus', section: 'fundus', type: 'bilateral', sides: EYES, of: { type: 'text', maxLength: 400 }, label: L('Rétine, macula, vaisseaux', 'Retina, macula, vessels', 'الشبكية والبقعة والأوعية') },
    { key: 'diagnoses', section: 'diagnosis', type: 'multi', carry: true, label: L('Diagnostics', 'Diagnoses', 'التشخيصات'), options: [
      opt('MYOPIA', 'Myopie', 'Myopia', 'قصر النظر'),
      opt('HYPEROPIA', 'Hypermétropie', 'Hyperopia', 'طول النظر'),
      opt('ASTIGMATISM', 'Astigmatisme', 'Astigmatism', 'اللابؤرية'),
      opt('PRESBYOPIA', 'Presbytie', 'Presbyopia', 'قصو البصر الشيخوخي'),
      opt('CATARACT', 'Cataracte', 'Cataract', 'الساد'),
      opt('GLAUCOMA', 'Glaucome', 'Glaucoma', 'الزرق'),
      opt('OHT', 'Hypertonie oculaire', 'Ocular hypertension', 'ارتفاع ضغط العين'),
      opt('DIABETIC_RETINOPATHY', 'Rétinopathie diabétique', 'Diabetic retinopathy', 'اعتلال الشبكية السكري'),
      opt('AMD', 'DMLA', 'Macular degeneration (AMD)', 'التنكس البقعي'),
      opt('KERATOCONUS', 'Kératocône', 'Keratoconus', 'القرنية المخروطية'),
      opt('STRABISMUS', 'Strabisme', 'Strabismus', 'الحول'),
      opt('AMBLYOPIA', 'Amblyopie', 'Amblyopia', 'كسل العين'),
      opt('DRY_EYE', 'Sécheresse oculaire', 'Dry eye', 'جفاف العين'),
      opt('CONJUNCTIVITIS', 'Conjonctivite', 'Conjunctivitis', 'التهاب الملتحمة'),
      opt('UVEITIS', 'Uvéite', 'Uveitis', 'التهاب العنبية'),
    ] },
    ...conclusionFields(),
  ],
  flags: [
    { key: 'iop_very_high', level: 'danger', label: L('Tension oculaire ≥ 30 mmHg', 'Eye pressure ≥ 30 mmHg', 'ضغط العين ≥ 30'), when: (d) => anyOf(d.iop, (x) => x >= 30) },
    { key: 'iop_high', level: 'warning', label: L('Tension oculaire > 21 mmHg', 'Eye pressure > 21 mmHg', 'ضغط العين > 21'), when: (d) => anyOf(d.iop, (x) => x > 21 && x < 30) },
    { key: 'iop_gap', level: 'warning', label: L('Écart de tension ≥ 5 mmHg entre les yeux', 'Pressure differs by ≥ 5 mmHg between eyes', 'فرق الضغط ≥ 5 بين العينين'), when: (d) => gap(d.iop) >= 5 },
    { key: 'cd', level: 'warning', label: L('Excavation papillaire suspecte', 'Suspicious optic disc cupping', 'تجويف مشبوه للقرص البصري'), when: (d) => anyOf(d.cdRatio, (x) => x >= 0.6) || gap(d.cdRatio) >= 0.2 },
    { key: 'low_vision', level: 'warning', label: L('Basse vision (≤ 3/10 corrigé)', 'Low vision (≤ 3/10 corrected)', 'ضعف البصر (≤ 3/10)'),
      when: (d) => nums(d.vaCorrected).length > 0 && Math.max(...nums(d.vaCorrected)) <= 3 },
  ],
  charts: [
    { field: 'iop', normal: { max: 21 } },
    { field: 'vaCorrected' },
    { field: 'cdRatio', normal: { max: 0.5 } },
  ],
  summary: ['vaCorrected', 'iop', 'cdRatio', 'diagnoses'],
  normal: {
    lens: { right: 'CLEAR', left: 'CLEAR' },
    anterior: { right: L('Calme', 'Quiet', 'هادئ'), left: L('Calme', 'Quiet', 'هادئ') },
    fundus: { right: L('Normal', 'Normal', 'طبيعي'), left: L('Normal', 'Normal', 'طبيعي') },
    conclusion: L('Examen ophtalmologique normal.', 'Normal eye exam.', 'فحص عيون طبيعي.'),
  },
};

// ─── Refraction = glasses prescription ────────────────────────────────────

const RX_SPHERE = { type: 'number' as const, unit: 'D', min: -30, max: 30, decimals: 2, signed: true };
const RX_CYL = { type: 'number' as const, unit: 'D', min: -10, max: 10, decimals: 2, signed: true };

const REFRACTION: RecordTypeDef = {
  key: 'REFRACTION',
  module: 'EYE',
  label: L('Ordonnance de lunettes', 'Glasses prescription', 'وصفة النظارات'),
  printable: true,
  sections: { distance: S.distance, near: S.near, lenses: S.lenses, notes: S.notes },
  fields: [
    { key: 'sphere', section: 'distance', type: 'bilateral', sides: EYES, of: RX_SPHERE, required: true, label: L('Sphère', 'Sphere', 'الكروي') },
    { key: 'cylinder', section: 'distance', type: 'bilateral', sides: EYES, of: RX_CYL, label: L('Cylindre', 'Cylinder', 'الأسطواني') },
    { key: 'axis', section: 'distance', type: 'bilateral', sides: EYES, of: { type: 'number', unit: '°', min: 0, max: 180, decimals: 0 }, label: L('Axe', 'Axis', 'المحور') },
    { key: 'addition', section: 'near', type: 'bilateral', sides: EYES, of: { type: 'number', unit: 'D', min: 0, max: 4, decimals: 2, signed: true }, label: L('Addition', 'Addition', 'الإضافة') },
    { key: 'lensType', section: 'lenses', type: 'select', carry: true, label: L('Type de verres', 'Lens type', 'نوع العدسات'), options: [
      opt('DISTANCE', 'Unifocaux de loin', 'Single vision, distance', 'أحادية البؤرة للبعيد'),
      opt('NEAR', 'Unifocaux de près', 'Single vision, reading', 'أحادية البؤرة للقراءة'),
      opt('PROGRESSIVE', 'Progressifs', 'Progressive', 'متدرجة'),
      opt('BIFOCAL', 'Bifocaux', 'Bifocal', 'ثنائية البؤرة'),
      opt('CONTACT', 'Lentilles de contact', 'Contact lenses', 'عدسات لاصقة'),
    ] },
    { key: 'treatments', section: 'lenses', type: 'multi', carry: true, label: L('Traitements des verres', 'Lens options', 'معالجات العدسات'), options: [
      opt('ANTI_REFLECTION', 'Antireflet', 'Anti-reflective', 'مضاد للانعكاس'),
      opt('BLUE_FILTER', 'Filtre lumière bleue', 'Blue light filter', 'مرشح الضوء الأزرق'),
      opt('PHOTOCHROMIC', 'Photochromiques', 'Photochromic', 'متغيرة اللون'),
      opt('TINTED', 'Teintés', 'Tinted', 'ملونة'),
      opt('HARDENED', 'Durcis', 'Scratch-resistant', 'مقواة'),
    ] },
    { key: 'pd', section: 'lenses', type: 'number', unit: 'mm', min: 40, max: 80, decimals: 1, carry: true, label: L('Écart pupillaire', 'Pupillary distance', 'المسافة بين الحدقتين') },
    { key: 'notes', section: 'notes', type: 'text', multiline: true, maxLength: 500, label: L('Remarques', 'Notes', 'ملاحظات') },
  ],
  computed: [
    { key: 'seRight', section: 'distance', unit: 'D', signed: true, decimals: 2, label: L('Équivalent sphérique OD', 'Spherical equivalent, right', 'المكافئ الكروي، اليمنى'),
      compute: (d) => sphericalEquivalent(d.sphere?.right, d.cylinder?.right) },
    { key: 'seLeft', section: 'distance', unit: 'D', signed: true, decimals: 2, label: L('Équivalent sphérique OG', 'Spherical equivalent, left', 'المكافئ الكروي، اليسرى'),
      compute: (d) => sphericalEquivalent(d.sphere?.left, d.cylinder?.left) },
  ],
  flags: [
    { key: 'axis_missing', level: 'danger', label: L('Cylindre sans axe', 'Cylinder without an axis', 'أسطواني بدون محور'),
      when: (d) => (['right', 'left'] as const).some((s) => isNum(d.cylinder?.[s]) && d.cylinder[s] !== 0 && !isNum(d.axis?.[s])) },
    { key: 'quarter', level: 'warning', label: L('Valeurs hors pas de 0,25 D', 'Values not in 0.25 D steps', 'قيم خارج خطوات 0.25'),
      when: (d) => [...nums(d.sphere), ...nums(d.cylinder), ...nums(d.addition)].some((x) => !quarter(x)) },
    { key: 'high_myopia', level: 'info', label: L('Forte myopie (≤ −6 D) : surveiller la rétine', 'High myopia (≤ −6 D): watch the retina', 'قصر نظر شديد: مراقبة الشبكية'),
      when: (d) => (['right', 'left'] as const).some((s) => (sphericalEquivalent(d.sphere?.[s], d.cylinder?.[s]) ?? 0) <= -6) },
  ],
  charts: [{ field: 'sphere' }],
  summary: ['sphere', 'cylinder', 'axis', 'addition', 'lensType'],
};

// ─── Glaucoma follow-up ───────────────────────────────────────────────────

const GLAUCOMA_FOLLOWUP: RecordTypeDef = {
  key: 'GLAUCOMA_FOLLOWUP',
  attachments: true,
  module: 'EYE',
  label: L('Suivi du glaucome', 'Glaucoma follow-up', 'متابعة الزرق'),
  sections: { pressure: S.pressure, structure: S.structure, treatment: S.treatment, notes: S.notes },
  fields: [
    { key: 'iop', section: 'pressure', type: 'bilateral', sides: EYES, required: true, of: { type: 'number', unit: 'mmHg', min: 3, max: 80, decimals: 0 }, label: L('Pression intraoculaire', 'Intraocular pressure', 'ضغط العين الداخلي') },
    { key: 'targetIop', section: 'pressure', type: 'number', unit: 'mmHg', min: 6, max: 30, decimals: 0, carry: true, label: L('Pression cible', 'Target pressure', 'الضغط المستهدف') },
    { key: 'vfMd', section: 'structure', type: 'bilateral', sides: EYES, of: { type: 'number', unit: 'dB', min: -35, max: 5, decimals: 1 }, label: L('Champ visuel : déviation moyenne (MD)', 'Visual field mean deviation (MD)', 'مجال الرؤية: الانحراف المتوسط') },
    { key: 'rnfl', section: 'structure', type: 'bilateral', sides: EYES, of: { type: 'number', unit: 'µm', min: 20, max: 160, decimals: 0 }, label: L('OCT : épaisseur des fibres (RNFL)', 'OCT nerve fibre layer (RNFL)', 'سماكة الألياف العصبية') },
    { key: 'drops', section: 'treatment', type: 'multi', carry: true, label: L('Traitement', 'Treatment', 'العلاج'), options: [
      opt('PROSTAGLANDIN', 'Prostaglandine', 'Prostaglandin', 'بروستاغلاندين'),
      opt('BETA_BLOCKER', 'Bêtabloquant (collyre)', 'Beta-blocker drops', 'قطرة حاصر بيتا'),
      opt('CAI', 'Inhibiteur de l\'anhydrase carbonique', 'Carbonic anhydrase inhibitor', 'مثبط الأنهيدراز'),
      opt('ALPHA_AGONIST', 'Alpha-agoniste', 'Alpha agonist', 'ناهض ألفا'),
      opt('SLT', 'Laser (SLT)', 'Laser (SLT)', 'ليزر'),
      opt('SURGERY', 'Chirurgie filtrante', 'Glaucoma surgery', 'جراحة الزرق'),
    ] },
    { key: 'adherence', section: 'treatment', type: 'select', label: L('Observance', 'Adherence', 'الالتزام'), options: [
      opt('GOOD', 'Bonne', 'Good', 'جيد'), opt('PARTIAL', 'Partielle', 'Partial', 'جزئي'), opt('POOR', 'Mauvaise', 'Poor', 'ضعيف'),
    ] },
    ...conclusionFields(),
  ],
  flags: [
    { key: 'above_target', level: 'warning', label: L('Pression au-dessus de la cible', 'Pressure above target', 'الضغط فوق الهدف'), when: (d) => isNum(d.targetIop) && anyOf(d.iop, (x) => x > d.targetIop) },
    { key: 'iop_very_high', level: 'danger', label: L('Tension oculaire ≥ 30 mmHg', 'Eye pressure ≥ 30 mmHg', 'ضغط العين ≥ 30'), when: (d) => anyOf(d.iop, (x) => x >= 30) },
    { key: 'field_severe', level: 'danger', label: L('Atteinte sévère du champ visuel (MD < −12 dB)', 'Severe visual field loss (MD < −12 dB)', 'فقدان شديد لمجال الرؤية'), when: (d) => anyOf(d.vfMd, (x) => x < -12) },
    { key: 'adherence', level: 'warning', label: L('Observance insuffisante', 'Poor adherence', 'التزام ضعيف'), when: (d) => d.adherence === 'POOR' || d.adherence === 'PARTIAL' },
  ],
  charts: [{ field: 'iop', normal: { max: 21 } }, { field: 'vfMd' }, { field: 'rnfl' }],
  summary: ['iop', 'targetIop', 'vfMd', 'drops'],
};

export const OPHTHALMOLOGY_RECORD_TYPES: RecordTypeDef[] = [EYE_EXAM, REFRACTION, GLAUCOMA_FOLLOWUP];
