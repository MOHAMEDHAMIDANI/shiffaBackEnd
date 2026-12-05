/**
 * Endocrinology: diabetes (module DIABETES) and thyroid (module THYROID).
 * General practice and internal medicine use the same records for chronic care.
 *
 * Formulas (check against the references before relying on them):
 * - eGFR CKD-EPI 2021 (race-free): 142 · min(Scr/κ,1)^α · max(Scr/κ,1)^−1.200 · 0.9938^age
 *   (· 1.012 if female); κ = 0.7 F / 0.9 M, α = −0.241 F / −0.302 M, Scr in mg/dL.
 *   Creatinine is entered in mg/L (Algerian labs) and divided by 10.
 * - CKD stages (KDIGO): G1 ≥ 90, G2 60–89, G3a 45–59, G3b 30–44, G4 15–29, G5 < 15.
 *   Albuminuria (UACR, mg/g): A1 < 30, A2 30–300, A3 > 300.
 * - HbA1c target ≤ 7 % for most adults (ADA).
 * - ACR TI-RADS 2017: points for composition, echogenicity, shape, margin and
 *   echogenic foci; TR1 0, TR2 2, TR3 3, TR4 4–6, TR5 ≥ 7. FNA when the
 *   nodule is ≥ 25 mm (TR3), ≥ 15 mm (TR4), ≥ 10 mm (TR5).
 */
import { ageOn } from './engine';
import { L, opt, conclusionFields, isNum, round, NORMAL_ABNORMAL } from './helpers';
import type { RecordTypeDef } from './types';

export function ckdEpi2021(creatMgL?: number, age?: number | null, sex?: 'M' | 'F' | null): number | null {
  if (!isNum(creatMgL) || creatMgL <= 0 || age == null || !sex) return null;
  const scr = creatMgL / 10;
  const k = sex === 'F' ? 0.7 : 0.9;
  const a = sex === 'F' ? -0.241 : -0.302;
  const v = 142 * Math.min(scr / k, 1) ** a * Math.max(scr / k, 1) ** -1.2 * 0.9938 ** age * (sex === 'F' ? 1.012 : 1);
  return Math.round(v);
}

export function ckdStage(egfr?: number | null): string | null {
  if (!isNum(egfr)) return null;
  if (egfr >= 90) return 'G1';
  if (egfr >= 60) return 'G2';
  if (egfr >= 45) return 'G3a';
  if (egfr >= 30) return 'G3b';
  if (egfr >= 15) return 'G4';
  return 'G5';
}

export function bmi(weightKg?: number, heightCm?: number): number | null {
  if (!isNum(weightKg) || !isNum(heightCm) || heightCm <= 0) return null;
  return round(weightKg / (heightCm / 100) ** 2, 1);
}

const TIRADS_POINTS: Record<string, Record<string, number>> = {
  composition: { CYSTIC: 0, SPONGIFORM: 0, MIXED: 1, SOLID: 2 },
  echogenicity: { ANECHOIC: 0, HYPER_ISO: 1, HYPO: 2, VERY_HYPO: 3 },
  shape: { WIDER: 0, TALLER: 3 },
  margin: { SMOOTH: 0, ILL_DEFINED: 0, LOBULATED: 2, EXTRATHYROIDAL: 3 },
  foci: { NONE: 0, COMET: 0, MACRO: 1, RIM: 2, PUNCTATE: 3 },
};

export function tiradsPoints(d: Record<string, any>): number | null {
  if (!d.composition || !d.echogenicity || !d.shape || !d.margin) return null;
  const p = (k: string, v: string) => TIRADS_POINTS[k][v] ?? 0;
  const foci = (Array.isArray(d.foci) ? d.foci : []).reduce((s: number, f: string) => s + p('foci', f), 0);
  return p('composition', d.composition) + p('echogenicity', d.echogenicity) + p('shape', d.shape) + p('margin', d.margin) + foci;
}

export function tiradsLevel(points: number | null): number | null {
  if (points == null) return null;
  if (points >= 7) return 5;
  if (points >= 4) return 4;
  if (points === 3) return 3;
  if (points === 2) return 2;
  return 1;
}

/** Size (mm) from which fine-needle aspiration is advised, by TI-RADS level. */
const FNA_FROM: Record<number, number> = { 3: 25, 4: 15, 5: 10 };

const S = {
  glucose: L('Équilibre glycémique', 'Glucose control', 'توازن السكر'),
  treatment: L('Traitement', 'Treatment', 'العلاج'),
  body: L('Mesures', 'Measurements', 'القياسات'),
  kidney: L('Reins', 'Kidneys', 'الكلى'),
  eyes: L('Yeux', 'Eyes', 'العيون'),
  feet: L('Pieds', 'Feet', 'القدمان'),
  lipids: L('Lipides et cœur', 'Lipids and heart', 'الدهون والقلب'),
  thyroid: L('Bilan thyroïdien', 'Thyroid tests', 'تحاليل الغدة الدرقية'),
  nodule: L('Nodule principal', 'Main nodule', 'العقدة الرئيسية'),
  gland: L('Glande', 'Gland', 'الغدة'),
  notes: L('Conclusion', 'Conclusion', 'الخلاصة'),
};

// ─── Diabetes follow-up ───────────────────────────────────────────────────

const DIABETES_VISIT: RecordTypeDef = {
  key: 'DIABETES_VISIT',
  module: 'DIABETES',
  label: L('Suivi du diabète', 'Diabetes follow-up', 'متابعة السكري'),
  sections: { glucose: S.glucose, treatment: S.treatment, body: S.body, notes: S.notes },
  fields: [
    { key: 'diabetesType', carry: true, section: 'glucose', type: 'select', label: L('Type de diabète', 'Diabetes type', 'نوع السكري'), options: [
      opt('T1', 'Type 1', 'Type 1', 'النوع 1'),
      opt('T2', 'Type 2', 'Type 2', 'النوع 2'),
      opt('PRE', 'Prédiabète', 'Prediabetes', 'ما قبل السكري'),
      opt('OTHER', 'Autre', 'Other', 'آخر'),
    ] },
    { key: 'hba1c', section: 'glucose', type: 'number', unit: '%', min: 3, max: 20, decimals: 1, label: L('HbA1c', 'HbA1c', 'الهيموغلوبين السكري') },
    { key: 'fastingGlucose', section: 'glucose', type: 'number', unit: 'g/L', min: 0.2, max: 6, decimals: 2, label: L('Glycémie à jeun', 'Fasting glucose', 'السكر صائم') },
    { key: 'hypos', section: 'glucose', type: 'select', label: L('Hypoglycémies', 'Low blood sugar episodes', 'نوبات هبوط السكر'), options: [
      opt('NONE', 'Aucune', 'None', 'لا يوجد'),
      opt('MILD', 'Légères', 'Mild', 'خفيفة'),
      opt('SEVERE', 'Sévères (aide d\'un tiers)', 'Severe (needed help)', 'شديدة (احتاج مساعدة)'),
    ] },
    { key: 'treatment', carry: true, section: 'treatment', type: 'multi', label: L('Traitement', 'Treatment', 'العلاج'), options: [
      opt('DIET', 'Règles hygiéno-diététiques', 'Diet and exercise', 'حمية ونشاط بدني'),
      opt('METFORMIN', 'Metformine', 'Metformin', 'ميتفورمين'),
      opt('SU', 'Sulfamide', 'Sulfonylurea', 'سلفونيل يوريا'),
      opt('DPP4', 'Gliptine', 'DPP-4 inhibitor', 'مثبط DPP-4'),
      opt('SGLT2', 'Gliflozine', 'SGLT2 inhibitor', 'مثبط SGLT2'),
      opt('GLP1', 'Analogue du GLP-1', 'GLP-1 agonist', 'ناهض GLP-1'),
      opt('INSULIN_BASAL', 'Insuline basale', 'Basal insulin', 'أنسولين قاعدي'),
      opt('INSULIN_BOLUS', 'Insuline rapide', 'Mealtime insulin', 'أنسولين سريع'),
      opt('PUMP', 'Pompe à insuline', 'Insulin pump', 'مضخة أنسولين'),
    ] },
    { key: 'insulinUnits', carry: true, section: 'treatment', type: 'number', unit: 'UI/j', min: 0, max: 400, decimals: 0, label: L('Dose totale d\'insuline', 'Total insulin dose', 'الجرعة الكلية للأنسولين'),
      showIf: { field: 'treatment', in: ['INSULIN_BASAL', 'INSULIN_BOLUS', 'PUMP'] } },
    { key: 'weightKg', section: 'body', type: 'number', unit: 'kg', min: 2, max: 300, decimals: 1, label: L('Poids', 'Weight', 'الوزن') },
    { key: 'heightCm', carry: true, section: 'body', type: 'number', unit: 'cm', min: 40, max: 230, decimals: 0, label: L('Taille', 'Height', 'الطول') },
    { key: 'waistCm', section: 'body', type: 'number', unit: 'cm', min: 30, max: 250, decimals: 0, label: L('Tour de taille', 'Waist', 'محيط الخصر') },
    { key: 'bpSys', section: 'body', type: 'number', unit: 'mmHg', min: 60, max: 280, decimals: 0, label: L('TA systolique', 'Systolic BP', 'الضغط الانقباضي') },
    { key: 'bpDia', section: 'body', type: 'number', unit: 'mmHg', min: 30, max: 160, decimals: 0, label: L('TA diastolique', 'Diastolic BP', 'الضغط الانبساطي') },
    ...conclusionFields(),
  ],
  computed: [
    { key: 'bmi', section: 'body', unit: 'kg/m²', label: L('IMC', 'BMI', 'مؤشر كتلة الجسم'), compute: (d) => bmi(d.weightKg, d.heightCm) },
  ],
  flags: [
    { key: 'hba1c_high', level: 'danger', label: L('HbA1c > 9 %', 'HbA1c > 9%', 'الهيموغلوبين السكري > 9%'), when: (d) => isNum(d.hba1c) && d.hba1c > 9 },
    { key: 'hba1c_above', level: 'warning', label: L('HbA1c au-dessus de 7 %', 'HbA1c above 7%', 'الهيموغلوبين السكري فوق 7%'), when: (d) => isNum(d.hba1c) && d.hba1c > 7 && d.hba1c <= 9 },
    { key: 'severe_hypo', level: 'danger', label: L('Hypoglycémie sévère', 'Severe hypoglycemia', 'هبوط سكر شديد'), when: (d) => d.hypos === 'SEVERE' },
    { key: 'bp', level: 'warning', label: L('TA au-dessus de 130/80', 'BP above 130/80', 'الضغط فوق 130/80'), when: (d) => (d.bpSys ?? 0) >= 130 || (d.bpDia ?? 0) >= 80 },
    { key: 'obesity', level: 'info', label: L('Obésité (IMC ≥ 30)', 'Obesity (BMI ≥ 30)', 'سمنة (≥ 30)'), when: (d) => isNum(d.bmi) && d.bmi >= 30 },
  ],
  charts: [
    { field: 'hba1c', normal: { max: 7 } },
    { field: 'fastingGlucose', normal: { min: 0.8, max: 1.3 } },
    { field: 'weightKg' },
  ],
  summary: ['hba1c', 'fastingGlucose', 'treatment', 'weightKg', 'bpSys'],
};

// ─── Annual complications check ───────────────────────────────────────────

const DIABETES_ANNUAL: RecordTypeDef = {
  key: 'DIABETES_ANNUAL',
  module: 'DIABETES',
  label: L('Bilan annuel des complications', 'Annual complications check', 'الفحص السنوي للمضاعفات'),
  sections: { kidney: S.kidney, eyes: S.eyes, feet: S.feet, lipids: S.lipids, notes: S.notes },
  fields: [
    { key: 'creatinine', section: 'kidney', type: 'number', unit: 'mg/L', min: 1, max: 200, decimals: 1, label: L('Créatinine', 'Creatinine', 'الكرياتينين') },
    { key: 'uacr', section: 'kidney', type: 'number', unit: 'mg/g', min: 0, max: 10000, decimals: 0, label: L('Albuminurie (rapport albumine/créatinine)', 'Urine albumin (albumin/creatinine ratio)', 'الألبومين في البول') },
    { key: 'fundus', section: 'eyes', type: 'select', label: L('Fond d\'œil', 'Eye exam (fundus)', 'فحص قاع العين'), options: [
      opt('NORMAL', 'Normal', 'Normal', 'طبيعي'),
      opt('NPDR_MILD', 'Rétinopathie non proliférante minime', 'Mild non-proliferative retinopathy', 'اعتلال شبكية خفيف'),
      opt('NPDR_SEVERE', 'Rétinopathie non proliférante sévère', 'Severe non-proliferative retinopathy', 'اعتلال شبكية شديد'),
      opt('PDR', 'Rétinopathie proliférante', 'Proliferative retinopathy', 'اعتلال شبكية تكاثري'),
      opt('MACULAR_EDEMA', 'Œdème maculaire', 'Macular edema', 'وذمة البقعة'),
      opt('NOT_DONE', 'Non fait', 'Not done', 'لم يُجرَ'),
    ] },
    { key: 'monofilament', section: 'feet', type: 'select', options: NORMAL_ABNORMAL, label: L('Test au monofilament', 'Monofilament test', 'اختبار الخيط الأحادي') },
    { key: 'pulses', section: 'feet', type: 'select', label: L('Pouls pédieux', 'Foot pulses', 'نبض القدم'), options: [
      opt('PRESENT', 'Perçus', 'Present', 'محسوس'),
      opt('WEAK', 'Faibles', 'Weak', 'ضعيف'),
      opt('ABSENT', 'Absents', 'Absent', 'غائب'),
    ] },
    { key: 'deformity', section: 'feet', type: 'boolean', label: L('Déformation / hyperkératose', 'Deformity / callus', 'تشوه / تقرن') },
    { key: 'ulcer', section: 'feet', type: 'boolean', label: L('Plaie ou ulcère', 'Wound or ulcer', 'جرح أو قرحة') },
    { key: 'ldl', section: 'lipids', type: 'number', unit: 'g/L', min: 0.1, max: 5, decimals: 2, label: L('LDL-cholestérol', 'LDL cholesterol', 'الكوليسترول الضار') },
    { key: 'triglycerides', section: 'lipids', type: 'number', unit: 'g/L', min: 0.1, max: 30, decimals: 2, label: L('Triglycérides', 'Triglycerides', 'الدهون الثلاثية') },
    { key: 'ecg', section: 'lipids', type: 'select', options: NORMAL_ABNORMAL, label: L('ECG', 'ECG', 'تخطيط القلب') },
    ...conclusionFields(),
  ],
  computed: [
    { key: 'egfr', section: 'kidney', unit: 'mL/min/1,73 m²', label: L('DFG (CKD-EPI 2021)', 'eGFR (CKD-EPI 2021)', 'معدل الترشيح الكبيبي'),
      compute: (d, ctx) => ckdEpi2021(d.creatinine, ageOn(ctx.patient.dateOfBirth, ctx.recordedOn), ctx.patient.sex) },
    { key: 'ckdStage', section: 'kidney', format: 'text', label: L('Stade (KDIGO)', 'Stage (KDIGO)', 'المرحلة'),
      compute: (d) => {
        const g = ckdStage(d.egfr);
        if (!g) return null;
        const a = !isNum(d.uacr) ? '' : d.uacr < 30 ? ' A1' : d.uacr <= 300 ? ' A2' : ' A3';
        return g + a;
      } },
    { key: 'footRisk', section: 'feet', format: 'text', label: L('Grade podologique', 'Foot risk', 'خطر القدم'),
      options: [
        opt('LOW', 'Risque faible', 'Low risk', 'خطر منخفض'),
        opt('MODERATE', 'Risque modéré', 'Moderate risk', 'خطر متوسط'),
        opt('HIGH', 'Risque élevé', 'High risk', 'خطر مرتفع'),
        opt('ULCER', 'Plaie active', 'Active wound', 'جرح نشط'),
      ],
      compute: (d) => {
        if (d.ulcer) return 'ULCER';
        if (!d.monofilament && !d.pulses) return null;
        const neuro = d.monofilament === 'ABNORMAL';
        const arterial = d.pulses === 'WEAK' || d.pulses === 'ABSENT';
        if (neuro && (arterial || d.deformity)) return 'HIGH';
        if (neuro || arterial) return 'MODERATE';
        return 'LOW';
      } },
  ],
  flags: [
    { key: 'ulcer', level: 'danger', label: L('Plaie du pied diabétique', 'Diabetic foot wound', 'جرح القدم السكرية'), when: (d) => d.ulcer === true },
    { key: 'foot_high', level: 'warning', label: L('Pied à haut risque : soins podologiques', 'High-risk foot: podiatry care', 'قدم عالية الخطر: رعاية القدم'), when: (d) => d.footRisk === 'HIGH' },
    { key: 'egfr_low', level: 'danger', label: L('DFG < 30', 'eGFR < 30', 'الترشيح < 30'), when: (d) => isNum(d.egfr) && d.egfr < 30 },
    { key: 'egfr_mid', level: 'warning', label: L('DFG < 60', 'eGFR < 60', 'الترشيح < 60'), when: (d) => isNum(d.egfr) && d.egfr >= 30 && d.egfr < 60 },
    { key: 'uacr_a3', level: 'danger', label: L('Albuminurie > 300 mg/g', 'Albuminuria > 300 mg/g', 'ألبومين > 300'), when: (d) => isNum(d.uacr) && d.uacr > 300 },
    { key: 'uacr_a2', level: 'warning', label: L('Microalbuminurie (30–300 mg/g)', 'Moderately increased albuminuria (30–300 mg/g)', 'ألبومين دقيق (30–300)'), when: (d) => isNum(d.uacr) && d.uacr >= 30 && d.uacr <= 300 },
    { key: 'retina', level: 'danger', label: L('Rétinopathie à adresser à l\'ophtalmologue', 'Retinopathy: refer to ophthalmology', 'اعتلال الشبكية: تحويل لطبيب العيون'),
      when: (d) => ['NPDR_SEVERE', 'PDR', 'MACULAR_EDEMA'].includes(d.fundus) },
    { key: 'fundus_due', level: 'info', label: L('Fond d\'œil à faire', 'Eye exam to do', 'فحص قاع العين مطلوب'), when: (d) => !d.fundus || d.fundus === 'NOT_DONE' },
    { key: 'ldl', level: 'warning', label: L('LDL au-dessus de 1 g/L', 'LDL above 1 g/L', 'الكوليسترول الضار فوق 1 غ/ل'), when: (d) => isNum(d.ldl) && d.ldl > 1 },
  ],
  charts: [{ field: 'egfr', normal: { min: 60 } }, { field: 'uacr', normal: { max: 30 } }, { field: 'ldl', normal: { max: 1 } }],
  summary: ['egfr', 'ckdStage', 'uacr', 'fundus', 'footRisk', 'ldl'],
};

// ─── Thyroid follow-up ────────────────────────────────────────────────────

const THYROID_VISIT: RecordTypeDef = {
  key: 'THYROID_VISIT',
  module: 'THYROID',
  label: L('Suivi thyroïdien', 'Thyroid follow-up', 'متابعة الغدة الدرقية'),
  sections: { thyroid: S.thyroid, treatment: S.treatment, notes: S.notes },
  fields: [
    { key: 'diagnosis', carry: true, section: 'thyroid', type: 'select', label: L('Diagnostic', 'Diagnosis', 'التشخيص'), options: [
      opt('HYPO', 'Hypothyroïdie', 'Hypothyroidism', 'قصور الغدة الدرقية'),
      opt('HASHIMOTO', 'Thyroïdite de Hashimoto', 'Hashimoto\'s thyroiditis', 'التهاب هاشيموتو'),
      opt('GRAVES', 'Maladie de Basedow', 'Graves\' disease', 'داء غريفز'),
      opt('HYPER_NODULAR', 'Goitre toxique / nodule toxique', 'Toxic nodule / goiter', 'عقدة سامة'),
      opt('NODULE', 'Nodule(s)', 'Nodule(s)', 'عقيدات'),
      opt('GOITER', 'Goitre simple', 'Simple goiter', 'تضخم بسيط'),
      opt('CANCER', 'Cancer opéré (surveillance)', 'Treated cancer (follow-up)', 'سرطان معالج (متابعة)'),
      opt('OTHER', 'Autre', 'Other', 'آخر'),
    ] },
    { key: 'tsh', section: 'thyroid', type: 'number', unit: 'mUI/L', min: 0, max: 500, decimals: 2, label: L('TSH', 'TSH', 'TSH') },
    { key: 'ft4', section: 'thyroid', type: 'number', unit: 'pmol/L', min: 0, max: 150, decimals: 1, label: L('T4 libre', 'Free T4', 'T4 الحر') },
    { key: 'ft3', section: 'thyroid', type: 'number', unit: 'pmol/L', min: 0, max: 60, decimals: 1, label: L('T3 libre', 'Free T3', 'T3 الحر') },
    { key: 'antibodies', carry: true, section: 'thyroid', type: 'select', label: L('Anticorps', 'Antibodies', 'الأجسام المضادة'), options: [
      opt('NEG', 'Négatifs', 'Negative', 'سلبية'),
      opt('ANTI_TPO', 'Anti-TPO positifs', 'Anti-TPO positive', 'Anti-TPO إيجابية'),
      opt('TRAB', 'Anti-récepteur de la TSH positifs', 'TSH-receptor antibodies positive', 'TRAb إيجابية'),
    ] },
    { key: 'drug', carry: true, section: 'treatment', type: 'select', label: L('Traitement', 'Treatment', 'العلاج'), options: [
      opt('NONE', 'Aucun', 'None', 'بدون'),
      opt('LEVOTHYROXINE', 'Lévothyroxine', 'Levothyroxine', 'ليفوثيروكسين'),
      opt('CARBIMAZOLE', 'Carbimazole / thiamazole', 'Carbimazole / methimazole', 'كاربيمازول'),
      opt('PTU', 'Propylthiouracile', 'Propylthiouracil', 'بروبيل ثيويوراسيل'),
      opt('BETA_BLOCKER', 'Bêtabloquant', 'Beta-blocker', 'حاصر بيتا'),
    ] },
    { key: 'doseMcg', carry: true, section: 'treatment', type: 'number', unit: 'µg/j', min: 0, max: 500, decimals: 0, label: L('Dose de lévothyroxine', 'Levothyroxine dose', 'جرعة ليفوثيروكسين'), showIf: { field: 'drug', in: ['LEVOTHYROXINE'] } },
    { key: 'doseMg', carry: true, section: 'treatment', type: 'number', unit: 'mg/j', min: 0, max: 900, decimals: 0, label: L('Dose d\'antithyroïdien', 'Antithyroid dose', 'جرعة مضاد الغدة'), showIf: { field: 'drug', in: ['CARBIMAZOLE', 'PTU'] } },
    { key: 'weightKg', section: 'treatment', type: 'number', unit: 'kg', min: 2, max: 300, decimals: 1, label: L('Poids', 'Weight', 'الوزن') },
    { key: 'hr', section: 'treatment', type: 'number', unit: 'bpm', min: 20, max: 250, decimals: 0, label: L('Fréquence cardiaque', 'Heart rate', 'نبض القلب') },
    ...conclusionFields(),
  ],
  flags: [
    { key: 'tsh_suppressed', level: 'warning', label: L('TSH effondrée (< 0,1)', 'Suppressed TSH (< 0.1)', 'TSH منخفض جدا (< 0.1)'), when: (d) => isNum(d.tsh) && d.tsh < 0.1 },
    { key: 'tsh_high', level: 'warning', label: L('TSH > 10', 'TSH > 10', 'TSH > 10'), when: (d) => isNum(d.tsh) && d.tsh > 10 },
    { key: 'tsh_out', level: 'info', label: L('TSH hors normes', 'TSH out of range', 'TSH خارج المعدل'), when: (d) => isNum(d.tsh) && ((d.tsh >= 0.1 && d.tsh < 0.4) || (d.tsh > 4 && d.tsh <= 10)) },
    { key: 'antithyroid', level: 'info', label: L('Antithyroïdien : surveiller la NFS (fièvre, angine)', 'Antithyroid drug: watch blood count (fever, sore throat)', 'مضاد الغدة: مراقبة تعداد الدم'), when: (d) => d.drug === 'CARBIMAZOLE' || d.drug === 'PTU' },
  ],
  charts: [{ field: 'tsh', normal: { min: 0.4, max: 4 } }, { field: 'ft4' }, { field: 'weightKg' }],
  summary: ['diagnosis', 'tsh', 'ft4', 'drug', 'doseMcg'],
};

// ─── Thyroid ultrasound (TI-RADS) ─────────────────────────────────────────

const THYROID_US: RecordTypeDef = {
  key: 'THYROID_US',
  attachments: true,
  module: 'THYROID',
  label: L('Échographie thyroïdienne', 'Thyroid ultrasound', 'أشعة الغدة الدرقية'),
  sections: { gland: S.gland, nodule: S.nodule, notes: S.notes },
  fields: [
    { key: 'volumeRight', section: 'gland', type: 'number', unit: 'mL', min: 0, max: 200, decimals: 1, label: L('Volume du lobe droit', 'Right lobe volume', 'حجم الفص الأيمن') },
    { key: 'volumeLeft', section: 'gland', type: 'number', unit: 'mL', min: 0, max: 200, decimals: 1, label: L('Volume du lobe gauche', 'Left lobe volume', 'حجم الفص الأيسر') },
    { key: 'parenchyma', section: 'gland', type: 'select', label: L('Parenchyme', 'Parenchyma', 'النسيج'), options: [
      opt('HOMOGENEOUS', 'Homogène', 'Homogeneous', 'متجانس'),
      opt('HETEROGENEOUS', 'Hétérogène', 'Heterogeneous', 'غير متجانس'),
      opt('THYROIDITIS', 'Aspect de thyroïdite', 'Thyroiditis pattern', 'مظهر التهاب'),
    ] },
    { key: 'noduleCount', section: 'gland', type: 'number', min: 0, max: 50, decimals: 0, label: L('Nombre de nodules', 'Number of nodules', 'عدد العقيدات') },
    { key: 'lobe', section: 'nodule', type: 'select', label: L('Siège', 'Location', 'الموقع'), options: [
      opt('RIGHT', 'Lobe droit', 'Right lobe', 'الفص الأيمن'),
      opt('LEFT', 'Lobe gauche', 'Left lobe', 'الفص الأيسر'),
      opt('ISTHMUS', 'Isthme', 'Isthmus', 'البرزخ'),
    ] },
    { key: 'sizeMm', section: 'nodule', type: 'number', unit: 'mm', min: 1, max: 150, decimals: 0, label: L('Grand axe', 'Largest size', 'القطر الأكبر') },
    { key: 'composition', section: 'nodule', type: 'select', label: L('Composition', 'Composition', 'التركيب'), options: [
      opt('CYSTIC', 'Kystique', 'Cystic', 'كيسي'),
      opt('SPONGIFORM', 'Spongiforme', 'Spongiform', 'إسفنجي'),
      opt('MIXED', 'Mixte', 'Mixed cystic and solid', 'مختلط'),
      opt('SOLID', 'Solide', 'Solid', 'صلب'),
    ] },
    { key: 'echogenicity', section: 'nodule', type: 'select', label: L('Échogénicité', 'Echogenicity', 'الصدى'), options: [
      opt('ANECHOIC', 'Anéchogène', 'Anechoic', 'عديم الصدى'),
      opt('HYPER_ISO', 'Hyper / isoéchogène', 'Hyper / isoechoic', 'مفرط / متساوي الصدى'),
      opt('HYPO', 'Hypoéchogène', 'Hypoechoic', 'ناقص الصدى'),
      opt('VERY_HYPO', 'Très hypoéchogène', 'Very hypoechoic', 'ناقص الصدى بشدة'),
    ] },
    { key: 'shape', section: 'nodule', type: 'select', label: L('Forme', 'Shape', 'الشكل'), options: [
      opt('WIDER', 'Plus large que haut', 'Wider than tall', 'أعرض من الطول'),
      opt('TALLER', 'Plus haut que large', 'Taller than wide', 'أطول من العرض'),
    ] },
    { key: 'margin', section: 'nodule', type: 'select', label: L('Contours', 'Margin', 'الحواف'), options: [
      opt('SMOOTH', 'Réguliers', 'Smooth', 'منتظمة'),
      opt('ILL_DEFINED', 'Flous', 'Ill-defined', 'غير واضحة'),
      opt('LOBULATED', 'Lobulés / irréguliers', 'Lobulated / irregular', 'مفصصة / غير منتظمة'),
      opt('EXTRATHYROIDAL', 'Extension extrathyroïdienne', 'Extra-thyroidal extension', 'امتداد خارج الغدة'),
    ] },
    { key: 'foci', section: 'nodule', type: 'multi', label: L('Foyers échogènes', 'Echogenic foci', 'البؤر الصدوية'), options: [
      opt('NONE', 'Aucun', 'None', 'لا يوجد'),
      opt('COMET', 'Queues de comète', 'Comet-tail artifacts', 'ذيل المذنب'),
      opt('MACRO', 'Macrocalcifications', 'Macrocalcifications', 'تكلسات كبيرة'),
      opt('RIM', 'Calcifications périphériques', 'Rim calcifications', 'تكلسات محيطية'),
      opt('PUNCTATE', 'Microcalcifications', 'Punctate foci', 'تكلسات دقيقة'),
    ] },
    { key: 'lymphNodes', section: 'nodule', type: 'select', options: NORMAL_ABNORMAL, label: L('Ganglions cervicaux', 'Neck lymph nodes', 'العقد اللمفاوية') },
    ...conclusionFields(),
  ],
  computed: [
    { key: 'tiradsPoints', section: 'nodule', label: L('Points TI-RADS', 'TI-RADS points', 'نقاط TI-RADS'), compute: (d) => tiradsPoints(d) },
    { key: 'tirads', section: 'nodule', format: 'text', label: L('Catégorie TI-RADS (ACR)', 'TI-RADS category (ACR)', 'فئة TI-RADS'),
      compute: (d) => {
        const lvl = tiradsLevel(d.tiradsPoints ?? null);
        return lvl == null ? null : `TR${lvl}`;
      } },
  ],
  flags: [
    { key: 'fna', level: 'warning', label: L('Cytoponction recommandée (taille et TI-RADS)', 'Fine-needle aspiration advised (size and TI-RADS)', 'يوصى بالخزعة بالإبرة'),
      when: (d) => {
        const lvl = tiradsLevel(d.tiradsPoints ?? null);
        return lvl != null && FNA_FROM[lvl] != null && isNum(d.sizeMm) && d.sizeMm >= FNA_FROM[lvl];
      } },
    { key: 'tr5', level: 'danger', label: L('Nodule TR5 (fortement suspect)', 'TR5 nodule (highly suspicious)', 'عقدة TR5 (مشبوهة جدا)'), when: (d) => tiradsLevel(d.tiradsPoints ?? null) === 5 },
    { key: 'nodes', level: 'danger', label: L('Ganglions suspects', 'Suspicious lymph nodes', 'عقد مشبوهة'), when: (d) => d.lymphNodes === 'ABNORMAL' },
  ],
  charts: [{ field: 'sizeMm' }],
  summary: ['sizeMm', 'tirads', 'noduleCount', 'parenchyma'],
};

export const ENDOCRINOLOGY_RECORD_TYPES: RecordTypeDef[] = [DIABETES_VISIT, DIABETES_ANNUAL, THYROID_VISIT, THYROID_US];
