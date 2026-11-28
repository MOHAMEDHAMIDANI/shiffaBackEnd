/**
 * Carnet de santé seed data (upserted at startup by BookletSeedService).
 *
 * !! TO VERIFY before production !!
 * - DZ_PEV follows the Algerian national calendar (MSPRH, 2016 version as
 *   understood here). Ages and doses must be checked against the current
 *   official calendar by a pediatrician; edit this file (or the tables)
 *   rather than the code.
 * - Screening rules are common adult recommendations, to review with doctors.
 */

const DAY = 1;
const MONTH = 30.4375;
const YEAR = 365.25;
const d = (days: number) => Math.round(days);

export interface SeedVaccine {
  code: string;
  fr: string;
  en: string;
  ar: string;
  diseases: string[];
  national: boolean;
}

export interface SeedDose {
  code: string;
  vaccine: string;
  label: string;
  ageDays: number;
  ageMaxDays?: number;
  sex?: 'M' | 'F';
  context?: 'CHILD' | 'ADULT' | 'PREGNANCY';
  repeatEveryDays?: number;
}

export const VACCINES: SeedVaccine[] = [
  { code: 'BCG', fr: 'BCG', en: 'BCG', ar: 'البي سي جي', diseases: ['tuberculose'], national: true },
  { code: 'HEPB', fr: 'Hépatite B', en: 'Hepatitis B', ar: 'التهاب الكبد ب', diseases: ['hépatite B'], national: true },
  { code: 'VPO', fr: 'Polio oral (VPO)', en: 'Oral polio (OPV)', ar: 'شلل الأطفال الفموي', diseases: ['poliomyélite'], national: true },
  { code: 'VPI', fr: 'Polio injectable (VPI)', en: 'Inactivated polio (IPV)', ar: 'شلل الأطفال بالحقن', diseases: ['poliomyélite'], national: true },
  { code: 'PENTA', fr: 'DTC-Hib-HépB (pentavalent)', en: 'DTP-Hib-HepB (pentavalent)', ar: 'الخماسي', diseases: ['diphtérie', 'tétanos', 'coqueluche', 'Haemophilus influenzae b', 'hépatite B'], national: true },
  { code: 'PNEUMO', fr: 'Pneumocoque conjugué', en: 'Pneumococcal conjugate', ar: 'المكورات الرئوية', diseases: ['pneumocoque'], national: true },
  { code: 'ROR', fr: 'Rougeole-Oreillons-Rubéole (ROR)', en: 'Measles-Mumps-Rubella (MMR)', ar: 'الحصبة والنكاف والحصبة الألمانية', diseases: ['rougeole', 'oreillons', 'rubéole'], national: true },
  { code: 'DTC', fr: 'DTC (diphtérie-tétanos-coqueluche)', en: 'DTP', ar: 'الثلاثي', diseases: ['diphtérie', 'tétanos', 'coqueluche'], national: true },
  { code: 'DT_ENFANT', fr: 'DT enfant', en: 'DT (child)', ar: 'الثنائي للأطفال', diseases: ['diphtérie', 'tétanos'], national: true },
  { code: 'DT_ADULTE', fr: 'dT adulte', en: 'Td (adult)', ar: 'الثنائي للكبار', diseases: ['diphtérie', 'tétanos'], national: true },
  { code: 'GRIPPE', fr: 'Grippe saisonnière', en: 'Seasonal flu', ar: 'الأنفلونزا الموسمية', diseases: ['grippe'], national: false },
  { code: 'COVID19', fr: 'COVID-19', en: 'COVID-19', ar: 'كوفيد-19', diseases: ['COVID-19'], national: false },
  { code: 'HEPA', fr: 'Hépatite A', en: 'Hepatitis A', ar: 'التهاب الكبد أ', diseases: ['hépatite A'], national: false },
  { code: 'VARICELLE', fr: 'Varicelle', en: 'Chickenpox', ar: 'جدري الماء', diseases: ['varicelle'], national: false },
  { code: 'ROTAVIRUS', fr: 'Rotavirus', en: 'Rotavirus', ar: 'فيروس الروتا', diseases: ['rotavirus'], national: false },
  { code: 'HPV', fr: 'Papillomavirus (HPV)', en: 'HPV', ar: 'فيروس الورم الحليمي', diseases: ['HPV'], national: false },
  { code: 'MENINGO', fr: 'Méningocoque', en: 'Meningococcal', ar: 'المكورات السحائية', diseases: ['méningocoque'], national: false },
  { code: 'FIEVRE_JAUNE', fr: 'Fièvre jaune', en: 'Yellow fever', ar: 'الحمى الصفراء', diseases: ['fièvre jaune'], national: false },
  { code: 'RAGE', fr: 'Rage', en: 'Rabies', ar: 'داء الكلب', diseases: ['rage'], national: false },
];

/** DZ_PEV — national calendar. TO VERIFY with the current official version. */
export const DZ_PEV: SeedDose[] = [
  { code: 'BIRTH_BCG', vaccine: 'BCG', label: 'Naissance', ageDays: 0, ageMaxDays: d(YEAR) },
  { code: 'BIRTH_HEPB', vaccine: 'HEPB', label: 'Naissance', ageDays: 0, ageMaxDays: d(30) },
  { code: 'BIRTH_VPO', vaccine: 'VPO', label: 'Naissance (VPO 0)', ageDays: 0, ageMaxDays: d(30) },
  { code: 'M2_PENTA', vaccine: 'PENTA', label: '2 mois (dose 1)', ageDays: d(2 * MONTH) },
  { code: 'M2_VPO', vaccine: 'VPO', label: '2 mois (dose 1)', ageDays: d(2 * MONTH) },
  { code: 'M2_PNEUMO', vaccine: 'PNEUMO', label: '2 mois (dose 1)', ageDays: d(2 * MONTH) },
  { code: 'M3_VPI', vaccine: 'VPI', label: '3 mois', ageDays: d(3 * MONTH) },
  { code: 'M4_PENTA', vaccine: 'PENTA', label: '4 mois (dose 2)', ageDays: d(4 * MONTH) },
  { code: 'M4_VPO', vaccine: 'VPO', label: '4 mois (dose 2)', ageDays: d(4 * MONTH) },
  { code: 'M4_PNEUMO', vaccine: 'PNEUMO', label: '4 mois (dose 2)', ageDays: d(4 * MONTH) },
  { code: 'M11_ROR', vaccine: 'ROR', label: '11 mois (dose 1)', ageDays: d(11 * MONTH) },
  { code: 'M12_PNEUMO', vaccine: 'PNEUMO', label: '12 mois (rappel)', ageDays: d(12 * MONTH) },
  { code: 'M12_PENTA', vaccine: 'PENTA', label: '12 mois (dose 3)', ageDays: d(12 * MONTH) },
  { code: 'M12_VPO', vaccine: 'VPO', label: '12 mois (dose 3)', ageDays: d(12 * MONTH) },
  { code: 'M18_DTC', vaccine: 'DTC', label: '18 mois (rappel)', ageDays: d(18 * MONTH) },
  { code: 'M18_VPO', vaccine: 'VPO', label: '18 mois (rappel)', ageDays: d(18 * MONTH) },
  { code: 'M18_ROR', vaccine: 'ROR', label: '18 mois (dose 2)', ageDays: d(18 * MONTH) },
  { code: 'Y6_DT', vaccine: 'DT_ENFANT', label: '6 ans (rappel)', ageDays: d(6 * YEAR) },
  { code: 'Y6_VPO', vaccine: 'VPO', label: '6 ans (rappel)', ageDays: d(6 * YEAR) },
  { code: 'Y11_DT', vaccine: 'DT_ADULTE', label: '11-13 ans (rappel)', ageDays: d(11 * YEAR) },
  { code: 'Y11_VPO', vaccine: 'VPO', label: '11-13 ans (rappel)', ageDays: d(11 * YEAR) },
  { code: 'Y16_DT', vaccine: 'DT_ADULTE', label: '16-18 ans (rappel)', ageDays: d(16 * YEAR) },
  { code: 'ADULT_DT', vaccine: 'DT_ADULTE', label: 'Adulte : tous les 10 ans', ageDays: d(28 * YEAR), context: 'ADULT', repeatEveryDays: d(10 * YEAR) },
  { code: 'SENIOR_GRIPPE', vaccine: 'GRIPPE', label: '65 ans et plus : chaque automne', ageDays: d(65 * YEAR), context: 'ADULT', repeatEveryDays: d(YEAR) },
];

export interface SeedScreening {
  code: string;
  fr: string;
  en: string;
  ar: string;
  sex?: 'M' | 'F';
  ageMin: number;
  ageMax?: number;
  intervalMonths: number;
  conditionCodes?: string[];
  labTestCodes?: string[];
}

/** Common adult screenings — TO REVIEW with doctors. */
export const SCREENINGS: SeedScreening[] = [
  { code: 'BLOOD_PRESSURE', fr: 'Tension artérielle', en: 'Blood pressure', ar: 'ضغط الدم', ageMin: 18, intervalMonths: 12 },
  { code: 'GLYCEMIA', fr: 'Glycémie à jeun', en: 'Fasting glucose', ar: 'السكر في الدم صائم', ageMin: 40, intervalMonths: 36, labTestCodes: ['GLY', 'HBA1C'] },
  { code: 'LIPIDS', fr: 'Bilan lipidique', en: 'Lipid panel', ar: 'فحص الدهون', ageMin: 40, intervalMonths: 60, labTestCodes: ['CT', 'LDL'] },
  { code: 'DIABETES_HBA1C', fr: 'HbA1c (diabète)', en: 'HbA1c (diabetes)', ar: 'الهيموغلوبين السكري', ageMin: 0, intervalMonths: 3, conditionCodes: ['E10', 'E11', 'E14', 'DIABETE'], labTestCodes: ['HBA1C'] },
  { code: 'DIABETES_EYES', fr: 'Fond d\'œil (diabète)', en: 'Eye exam (diabetes)', ar: 'فحص قاع العين (السكري)', ageMin: 0, intervalMonths: 12, conditionCodes: ['E10', 'E11', 'E14', 'DIABETE'] },
  { code: 'DIABETES_KIDNEY', fr: 'Fonction rénale (diabète / HTA)', en: 'Kidney function (diabetes / HBP)', ar: 'وظائف الكلى (السكري / الضغط)', ageMin: 0, intervalMonths: 12, conditionCodes: ['E10', 'E11', 'E14', 'DIABETE', 'I10', 'HTA'], labTestCodes: ['CREAT', 'DFG'] },
  { code: 'MAMMOGRAPHY', fr: 'Mammographie', en: 'Mammography', ar: 'تصوير الثدي', sex: 'F', ageMin: 40, ageMax: 74, intervalMonths: 24 },
  { code: 'CERVICAL', fr: 'Frottis cervical', en: 'Cervical smear', ar: 'مسحة عنق الرحم', sex: 'F', ageMin: 25, ageMax: 65, intervalMonths: 36 },
  { code: 'COLORECTAL', fr: 'Dépistage du cancer colorectal', en: 'Colorectal cancer screening', ar: 'الكشف عن سرطان القولون', ageMin: 50, ageMax: 74, intervalMonths: 24 },
  { code: 'DENTAL', fr: 'Contrôle dentaire', en: 'Dental check-up', ar: 'فحص الأسنان', ageMin: 3, intervalMonths: 12 },
  { code: 'VISION_CHILD', fr: 'Vue (enfant)', en: 'Eyesight (child)', ar: 'النظر (طفل)', ageMin: 3, ageMax: 12, intervalMonths: 24 },
];

export const _units = { DAY, MONTH, YEAR };
