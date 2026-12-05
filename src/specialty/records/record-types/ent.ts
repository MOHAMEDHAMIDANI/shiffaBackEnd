/**
 * Ear, nose and throat (module ENT): audiogram (printable), tympanometry and
 * the ENT exam.
 *
 * References (check before relying on them):
 * - Pure-tone average (PTA) = mean air-conduction threshold at 500, 1000,
 *   2000 and 4000 Hz.
 * - WHO 2021 grades of hearing loss (better ear PTA): < 20 normal, 20–34
 *   mild, 35–49 moderate, 50–64 moderately severe, 65–79 severe, 80–94
 *   profound, ≥ 95 complete.
 * - Air-bone gap ≥ 15 dB (mean of 500–4000 Hz) = conductive component.
 * - PTA difference ≥ 15 dB between ears = asymmetric loss (look for a cause).
 */
import { L, opt, conclusionFields, isNum } from './helpers';
import type { InputField, L3, RecordTypeDef } from './types';

const EARS: { right: L3; left: L3 } = {
  right: L('Oreille droite', 'Right ear', 'الأذن اليمنى'),
  left: L('Oreille gauche', 'Left ear', 'الأذن اليسرى'),
};

const PTA_FREQS = [500, 1000, 2000, 4000];
const AIR_FREQS = [250, 500, 1000, 2000, 4000, 8000];
const BONE_FREQS = [500, 1000, 2000, 4000];

const DB = { type: 'number' as const, unit: 'dB', min: -10, max: 120, decimals: 0 };
const freqLabel = (hz: number) => (hz >= 1000 ? `${hz / 1000} kHz` : `${hz} Hz`);

/** Mean of the thresholds of one ear at the given frequencies (null if one is missing). */
export function meanThreshold(d: Record<string, any>, prefix: 'air' | 'bone', side: 'right' | 'left', freqs = PTA_FREQS): number | null {
  const v = freqs.map((f) => d[`${prefix}${f}`]?.[side]);
  if (v.some((x) => !isNum(x))) return null;
  return Math.round((v.reduce((s, x) => s + x, 0) / v.length) * 10) / 10;
}

export function whoGrade(pta: number | null): string | null {
  if (pta == null) return null;
  if (pta < 20) return 'NORMAL';
  if (pta < 35) return 'MILD';
  if (pta < 50) return 'MODERATE';
  if (pta < 65) return 'MOD_SEVERE';
  if (pta < 80) return 'SEVERE';
  if (pta < 95) return 'PROFOUND';
  return 'COMPLETE';
}

const GRADES = [
  opt('NORMAL', 'Audition normale', 'Normal hearing', 'سمع طبيعي'),
  opt('MILD', 'Surdité légère', 'Mild loss', 'نقص خفيف'),
  opt('MODERATE', 'Surdité modérée', 'Moderate loss', 'نقص متوسط'),
  opt('MOD_SEVERE', 'Surdité moyennement sévère', 'Moderately severe loss', 'نقص متوسط الشدة'),
  opt('SEVERE', 'Surdité sévère', 'Severe loss', 'نقص شديد'),
  opt('PROFOUND', 'Surdité profonde', 'Profound loss', 'نقص عميق'),
  opt('COMPLETE', 'Cophose', 'Complete loss', 'صمم كامل'),
];

const threshold = (prefix: 'air' | 'bone', hz: number, section: string): InputField => ({
  key: `${prefix}${hz}`, section, type: 'bilateral', sides: EARS, of: DB, label: L(freqLabel(hz), freqLabel(hz), freqLabel(hz)),
});

const S = {
  air: L('Conduction aérienne (dB HL)', 'Air conduction (dB HL)', 'التوصيل الهوائي'),
  bone: L('Conduction osseuse (dB HL)', 'Bone conduction (dB HL)', 'التوصيل العظمي'),
  result: L('Résultat', 'Result', 'النتيجة'),
  tymp: L('Tympanométrie', 'Tympanometry', 'قياس طبلة الأذن'),
  ears: L('Oreilles', 'Ears', 'الأذنان'),
  nose: L('Nez et sinus', 'Nose and sinuses', 'الأنف والجيوب'),
  throat: L('Gorge et larynx', 'Throat and larynx', 'الحلق والحنجرة'),
  neck: L('Cou', 'Neck', 'الرقبة'),
  notes: L('Conclusion', 'Conclusion', 'الخلاصة'),
};

const pta = (side: 'right' | 'left') => (d: Record<string, any>) => meanThreshold(d, 'air', side);
const airBoneGap = (d: Record<string, any>, side: 'right' | 'left') => {
  const air = meanThreshold(d, 'air', side, BONE_FREQS);
  const bone = meanThreshold(d, 'bone', side, BONE_FREQS);
  return air != null && bone != null ? air - bone : null;
};

// ─── Audiogram ────────────────────────────────────────────────────────────

const AUDIOGRAM: RecordTypeDef = {
  key: 'AUDIOGRAM',
  attachments: true,
  module: 'ENT',
  label: L('Audiogramme tonal', 'Pure-tone audiogram', 'تخطيط السمع'),
  printable: true,
  sections: { air: S.air, bone: S.bone, result: S.result, notes: S.notes },
  fields: [
    ...AIR_FREQS.map((hz) => threshold('air', hz, 'air')),
    ...BONE_FREQS.map((hz) => threshold('bone', hz, 'bone')),
    { key: 'speech', section: 'result', type: 'bilateral', sides: EARS, of: { type: 'number', unit: '%', min: 0, max: 100, decimals: 0 }, label: L('Intelligibilité vocale', 'Speech recognition', 'تمييز الكلام') },
    { key: 'hearingAid', section: 'result', type: 'select', carry: true, label: L('Appareillage', 'Hearing aids', 'المعينات السمعية'), options: [
      opt('NONE', 'Aucun', 'None', 'لا يوجد'), opt('RIGHT', 'Oreille droite', 'Right ear', 'الأذن اليمنى'), opt('LEFT', 'Oreille gauche', 'Left ear', 'الأذن اليسرى'), opt('BOTH', 'Les deux', 'Both', 'كلتاهما'), opt('IMPLANT', 'Implant cochléaire', 'Cochlear implant', 'زرع القوقعة'),
    ] },
    ...conclusionFields(),
  ],
  computed: [
    { key: 'ptaRight', section: 'result', unit: 'dB', label: L('Perte moyenne, oreille droite', 'Average loss, right ear', 'متوسط الفقد، اليمنى'), compute: pta('right') },
    { key: 'ptaLeft', section: 'result', unit: 'dB', label: L('Perte moyenne, oreille gauche', 'Average loss, left ear', 'متوسط الفقد، اليسرى'), compute: pta('left') },
    { key: 'gradeRight', section: 'result', format: 'text', options: GRADES, label: L('Degré (OMS), oreille droite', 'Grade (WHO), right ear', 'الدرجة، اليمنى'), compute: (d) => whoGrade(pta('right')(d)) },
    { key: 'gradeLeft', section: 'result', format: 'text', options: GRADES, label: L('Degré (OMS), oreille gauche', 'Grade (WHO), left ear', 'الدرجة، اليسرى'), compute: (d) => whoGrade(pta('left')(d)) },
  ],
  flags: [
    { key: 'asymmetric', level: 'warning', label: L('Surdité asymétrique (≥ 15 dB) : bilan étiologique', 'Asymmetric loss (≥ 15 dB): look for a cause', 'نقص غير متناظر: البحث عن السبب'),
      when: (d) => isNum(d.ptaRight) && isNum(d.ptaLeft) && Math.abs(d.ptaRight - d.ptaLeft) >= 15 },
    { key: 'conductive', level: 'info', label: L('Composante de transmission (Rinne ≥ 15 dB)', 'Conductive component (air-bone gap ≥ 15 dB)', 'مكون توصيلي'),
      when: (d) => (['right', 'left'] as const).some((s) => (airBoneGap(d, s) ?? 0) >= 15) },
    { key: 'aid', level: 'info', label: L('Appareillage à discuter (≥ 35 dB)', 'Consider hearing aids (≥ 35 dB)', 'مناقشة المعينات السمعية'),
      when: (d) => Math.min(d.ptaRight ?? 0, d.ptaLeft ?? 0) >= 35 && (!d.hearingAid || d.hearingAid === 'NONE') },
  ],
  charts: [{ field: 'ptaRight', normal: { max: 20 } }, { field: 'ptaLeft', normal: { max: 20 } }],
  summary: ['ptaRight', 'ptaLeft', 'gradeRight', 'gradeLeft'],
};

// ─── Tympanometry ─────────────────────────────────────────────────────────

const TYMPANOMETRY: RecordTypeDef = {
  key: 'TYMPANOMETRY',
  module: 'ENT',
  label: L('Tympanométrie', 'Tympanometry', 'قياس طبلة الأذن'),
  sections: { tymp: S.tymp, notes: S.notes },
  fields: [
    { key: 'type', section: 'tymp', type: 'bilateral', sides: EARS, required: true, label: L('Courbe', 'Curve type', 'نوع المنحنى'), of: { type: 'select', options: [
      opt('A', 'Type A (normal)', 'Type A (normal)', 'النوع A (طبيعي)'),
      opt('AS', 'Type As (rigide)', 'Type As (stiff)', 'النوع As'),
      opt('AD', 'Type Ad (hypercompliant)', 'Type Ad (flaccid)', 'النوع Ad'),
      opt('B', 'Type B (plate)', 'Type B (flat)', 'النوع B (مسطح)'),
      opt('C', 'Type C (dépression)', 'Type C (negative pressure)', 'النوع C (ضغط سلبي)'),
    ] } },
    { key: 'reflex', section: 'tymp', type: 'bilateral', sides: EARS, label: L('Réflexe stapédien', 'Stapedial reflex', 'منعكس الركاب'), of: { type: 'select', options: [
      opt('PRESENT', 'Présent', 'Present', 'موجود'), opt('ABSENT', 'Absent', 'Absent', 'غائب'),
    ] } },
    ...conclusionFields(),
  ],
  flags: [
    { key: 'effusion', level: 'warning', label: L('Courbe plate : épanchement probable', 'Flat curve: likely middle-ear fluid', 'منحنى مسطح: احتمال سائل'), when: (d) => d.type?.right === 'B' || d.type?.left === 'B' },
  ],
  summary: ['type', 'reflex'],
  normal: {
    type: { right: 'A', left: 'A' },
    reflex: { right: 'PRESENT', left: 'PRESENT' },
    conclusion: L('Tympanométrie normale des deux côtés.', 'Normal tympanometry on both sides.', 'قياس طبلة طبيعي في الجهتين.'),
  },
};

// ─── ENT exam ─────────────────────────────────────────────────────────────

const ENT_EXAM: RecordTypeDef = {
  key: 'ENT_EXAM',
  attachments: true,
  module: 'ENT',
  label: L('Examen ORL', 'ENT exam', 'فحص الأنف والأذن والحنجرة'),
  sections: { ears: S.ears, nose: S.nose, throat: S.throat, neck: S.neck, notes: S.notes },
  fields: [
    { key: 'otoscopy', section: 'ears', type: 'bilateral', sides: EARS, label: L('Otoscopie', 'Otoscopy', 'تنظير الأذن'), of: { type: 'select', options: [
      opt('NORMAL', 'Normale', 'Normal', 'طبيعي'),
      opt('WAX', 'Bouchon de cérumen', 'Wax', 'شمع'),
      opt('OTITIS_EXTERNA', 'Otite externe', 'Outer ear infection', 'التهاب الأذن الخارجية'),
      opt('AOM', 'Otite moyenne aiguë', 'Acute middle ear infection', 'التهاب الأذن الوسطى الحاد'),
      opt('OME', 'Otite séromuqueuse', 'Fluid behind the eardrum', 'التهاب الأذن المصلي'),
      opt('PERFORATION', 'Perforation tympanique', 'Perforated eardrum', 'ثقب الطبلة'),
      opt('CHOLESTEATOMA', 'Cholestéatome', 'Cholesteatoma', 'ورم كوليستيرولي'),
      opt('TUBE', 'Aérateur transtympanique', 'Ear tube', 'أنبوب تهوية'),
    ] } },
    { key: 'eardrumMarks', section: 'ears', type: 'marks', drawing: 'eardrum', label: L('Schéma des tympans', 'Eardrum drawing', 'رسم طبلة الأذن') },
    { key: 'earNotes', section: 'ears', type: 'bilateral', sides: EARS, of: { type: 'text', maxLength: 200 }, label: L('Précisions', 'Details', 'تفاصيل') },
    { key: 'nose', section: 'nose', type: 'multi', label: L('Nez', 'Nose', 'الأنف'), options: [
      opt('NORMAL', 'Normal', 'Normal', 'طبيعي'),
      opt('SEPTUM', 'Déviation de la cloison', 'Deviated septum', 'انحراف الحاجز'),
      opt('TURBINATES', 'Hypertrophie des cornets', 'Enlarged turbinates', 'تضخم القرينات'),
      opt('POLYPS', 'Polypes', 'Polyps', 'سلائل'),
      opt('RHINITIS', 'Rhinite', 'Rhinitis', 'التهاب الأنف'),
      opt('SINUSITIS', 'Sinusite', 'Sinusitis', 'التهاب الجيوب'),
      opt('EPISTAXIS', 'Épistaxis', 'Nosebleed', 'رعاف'),
    ] },
    { key: 'throat', section: 'throat', type: 'multi', label: L('Gorge', 'Throat', 'الحلق'), options: [
      opt('NORMAL', 'Normale', 'Normal', 'طبيعي'),
      opt('TONSIL_HYPERTROPHY', 'Hypertrophie amygdalienne', 'Enlarged tonsils', 'تضخم اللوزتين'),
      opt('TONSILLITIS', 'Angine', 'Tonsillitis', 'التهاب اللوزتين'),
      opt('ADENOIDS', 'Végétations adénoïdes', 'Adenoids', 'اللحمية'),
      opt('PHARYNGITIS', 'Pharyngite', 'Pharyngitis', 'التهاب البلعوم'),
      opt('DYSPHONIA', 'Dysphonie', 'Hoarse voice', 'بحة الصوت'),
    ] },
    { key: 'larynx', section: 'throat', type: 'text', maxLength: 400, label: L('Larynx (laryngoscopie)', 'Larynx (laryngoscopy)', 'الحنجرة') },
    { key: 'neckNodes', section: 'neck', type: 'select', label: L('Adénopathies cervicales', 'Neck lymph nodes', 'العقد اللمفاوية في الرقبة'), options: [
      opt('NONE', 'Absentes', 'None', 'لا يوجد'), opt('REACTIVE', 'Réactionnelles', 'Reactive', 'تفاعلية'), opt('SUSPICIOUS', 'Suspectes', 'Suspicious', 'مشبوهة'),
    ] },
    ...conclusionFields(),
  ],
  flags: [
    { key: 'cholesteatoma', level: 'danger', label: L('Cholestéatome : avis chirurgical', 'Cholesteatoma: surgical opinion', 'ورم كوليستيرولي: رأي جراحي'), when: (d) => d.otoscopy?.right === 'CHOLESTEATOMA' || d.otoscopy?.left === 'CHOLESTEATOMA' },
    { key: 'nodes', level: 'danger', label: L('Adénopathie suspecte', 'Suspicious lymph node', 'عقدة مشبوهة'), when: (d) => d.neckNodes === 'SUSPICIOUS' },
    { key: 'perforation', level: 'warning', label: L('Perforation tympanique : protéger de l\'eau', 'Perforated eardrum: keep water out', 'ثقب الطبلة: تجنب الماء'), when: (d) => d.otoscopy?.right === 'PERFORATION' || d.otoscopy?.left === 'PERFORATION' },
    { key: 'dysphonia', level: 'info', label: L('Dysphonie : laryngoscopie si > 3 semaines', 'Hoarse voice: laryngoscopy if > 3 weeks', 'بحة: تنظير إذا > 3 أسابيع'), when: (d) => (d.throat ?? []).includes('DYSPHONIA') && !d.larynx },
  ],
  summary: ['otoscopy', 'nose', 'throat', 'neckNodes'],
  normal: {
    neckNodes: 'NONE',
    conclusion: L('Examen ORL normal.', 'Normal ENT exam.', 'فحص أنف وأذن وحنجرة طبيعي.'),
  },
};

export const ENT_RECORD_TYPES: RecordTypeDef[] = [AUDIOGRAM, TYMPANOMETRY, ENT_EXAM];
