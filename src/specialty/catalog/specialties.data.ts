/**
 * The specialty catalog: the single source of truth for every specialty the
 * platform knows (medical, dental, paramedical).
 *
 * - `key` is what is stored in `doctor.specialization` and everywhere else.
 *   Keys are stable: never rename one; add an alias instead.
 * - `aliases` let `resolve()` map legacy free text ("Cardiologue",
 *   "Médecine générale", "DENTISTRY") back to a key. Compared without case
 *   or accents.
 * - `modules` are the clinical tools the specialty gets inside the
 *   consultation (see SpecialtyModuleKey). A sub-specialty inherits its
 *   parent's modules.
 *
 * Served to the website and the mobile app by GET /specialty/catalog.
 */

export type L3 = { fr: string; en: string; ar: string };

export type SpecialtyGroup =
  | 'GENERAL'
  | 'MEDICAL'
  | 'SURGICAL'
  | 'SENSORY'
  | 'WOMEN_CHILD'
  | 'MENTAL'
  | 'DIAGNOSTIC'
  | 'DENTAL'
  | 'PARAMEDICAL';

/**
 * Clinical modules. A module listed here but without a frontend component
 * yet is simply not shown (no "coming soon" tabs).
 */
export type SpecialtyModuleKey =
  | 'TOOTH_MAP'
  | 'DENTAL_CARE'
  | 'GROWTH'
  | 'VACCINES'
  | 'NEONATAL'
  | 'DEVELOPMENT'
  | 'PREGNANCY'
  | 'GYNECOLOGY'
  | 'CARDIO'
  | 'DIABETES'
  | 'THYROID'
  | 'EYE'
  | 'SKIN'
  | 'ENT'
  | 'MSK'
  | 'LUNG'
  | 'MENTAL'
  | 'NEURO'
  | 'GI'
  | 'KIDNEY'
  | 'URO'
  | 'ONCO'
  | 'SURGERY'
  | 'SESSIONS'
  | 'NUTRITION';

export interface SpecialtyDef {
  key: string;
  group: SpecialtyGroup;
  parent?: string;
  label: L3;
  /** What the practitioner is called (PDF header, doctor cards). */
  practitioner: L3;
  aliases: string[];
  modules: SpecialtyModuleKey[];
  /** One generic icon name (lucide). */
  icon: string;
}

export const SPECIALTY_GROUP_LABELS: Record<SpecialtyGroup, L3> = {
  GENERAL: { fr: 'Médecine générale et polyvalente', en: 'General practice', ar: 'الطب العام' },
  MEDICAL: { fr: 'Spécialités médicales', en: 'Medical specialties', ar: 'التخصصات الطبية' },
  SURGICAL: { fr: 'Spécialités chirurgicales', en: 'Surgical specialties', ar: 'التخصصات الجراحية' },
  SENSORY: { fr: 'Yeux, oreilles, nez, gorge', en: 'Eyes, ears, nose, throat', ar: 'العيون والأنف والأذن والحنجرة' },
  WOMEN_CHILD: { fr: 'Femme et enfant', en: 'Women and children', ar: 'المرأة والطفل' },
  MENTAL: { fr: 'Santé mentale', en: 'Mental health', ar: 'الصحة النفسية' },
  DIAGNOSTIC: { fr: 'Diagnostic', en: 'Diagnostics', ar: 'التشخيص' },
  DENTAL: { fr: 'Médecine dentaire', en: 'Dentistry', ar: 'طب الأسنان' },
  PARAMEDICAL: { fr: 'Paramédical', en: 'Allied health', ar: 'شبه الطبي' },
};

const S = (
  key: string,
  group: SpecialtyGroup,
  label: L3,
  practitioner: L3,
  aliases: string[],
  modules: SpecialtyModuleKey[],
  icon: string,
  parent?: string,
): SpecialtyDef => ({ key, group, label, practitioner, aliases, modules, icon, ...(parent ? { parent } : {}) });

export const SPECIALTIES: SpecialtyDef[] = [
  // ─── GENERAL ─────────────────────────────────────────────
  S('GENERAL_MEDICINE', 'GENERAL',
    { fr: 'Médecine générale', en: 'General medicine', ar: 'الطب العام' },
    { fr: 'Médecin généraliste', en: 'General practitioner', ar: 'طبيب عام' },
    ['generaliste', 'medecin generaliste', 'medecine generale', 'general practitioner', 'gp', 'family medicine', 'medecin de famille', 'mg'],
    ['CARDIO', 'DIABETES', 'THYROID', 'GROWTH', 'VACCINES', 'DEVELOPMENT', 'PREGNANCY'], 'stethoscope'),
  S('INTERNAL_MEDICINE', 'GENERAL',
    { fr: 'Médecine interne', en: 'Internal medicine', ar: 'الطب الداخلي' },
    { fr: 'Interniste', en: 'Internist', ar: 'طبيب مختص في الطب الداخلي' },
    ['interniste', 'medecine interne', 'internist'],
    ['CARDIO', 'DIABETES', 'THYROID', 'KIDNEY'], 'stethoscope'),
  S('EMERGENCY', 'GENERAL',
    { fr: 'Médecine d\'urgence', en: 'Emergency medicine', ar: 'طب الاستعجالات' },
    { fr: 'Urgentiste', en: 'Emergency physician', ar: 'طبيب استعجالات' },
    ['urgences', 'urgentiste', 'urgence', 'emergency medicine', 'samu'],
    [], 'siren'),
  S('OCCUPATIONAL_MEDICINE', 'GENERAL',
    { fr: 'Médecine du travail', en: 'Occupational medicine', ar: 'طب العمل' },
    { fr: 'Médecin du travail', en: 'Occupational physician', ar: 'طبيب العمل' },
    ['medecine du travail', 'medecin du travail', 'occupational health'],
    [], 'briefcase-medical'),
  S('SPORTS_MEDICINE', 'GENERAL',
    { fr: 'Médecine du sport', en: 'Sports medicine', ar: 'الطب الرياضي' },
    { fr: 'Médecin du sport', en: 'Sports physician', ar: 'طبيب رياضي' },
    ['medecine du sport', 'medecin du sport', 'medecine sportive'],
    ['MSK'], 'activity'),
  S('FORENSIC_MEDICINE', 'GENERAL',
    { fr: 'Médecine légale', en: 'Forensic medicine', ar: 'الطب الشرعي' },
    { fr: 'Médecin légiste', en: 'Forensic physician', ar: 'طبيب شرعي' },
    ['medecine legale', 'medecin legiste', 'legiste'],
    [], 'scale'),
  S('GERIATRICS', 'GENERAL',
    { fr: 'Gériatrie', en: 'Geriatrics', ar: 'طب الشيخوخة' },
    { fr: 'Gériatre', en: 'Geriatrician', ar: 'طبيب مختص في طب الشيخوخة' },
    ['geriatre', 'geriatrie', 'geriatrician', 'gerontologie'],
    ['CARDIO', 'DIABETES', 'NEURO'], 'user-round'),

  // ─── MEDICAL ─────────────────────────────────────────────
  S('CARDIOLOGY', 'MEDICAL',
    { fr: 'Cardiologie', en: 'Cardiology', ar: 'أمراض القلب والشرايين' },
    { fr: 'Cardiologue', en: 'Cardiologist', ar: 'طبيب مختص في أمراض القلب' },
    ['cardiologue', 'cardio', 'cardiologist', 'cardiologie interventionnelle'],
    ['CARDIO'], 'heart-pulse'),
  S('PULMONOLOGY', 'MEDICAL',
    { fr: 'Pneumologie', en: 'Pulmonology', ar: 'الأمراض الصدرية' },
    { fr: 'Pneumologue', en: 'Pulmonologist', ar: 'طبيب مختص في الأمراض الصدرية' },
    ['PNEUMOLOGY', 'pneumologue', 'pneumo', 'pneumo-phtisiologie', 'pneumophtisiologie', 'pulmonologist', 'phtisiologie'],
    ['LUNG'], 'wind'),
  S('GASTROENTEROLOGY', 'MEDICAL',
    { fr: 'Gastro-entérologie', en: 'Gastroenterology', ar: 'أمراض الجهاز الهضمي' },
    { fr: 'Gastro-entérologue', en: 'Gastroenterologist', ar: 'طبيب مختص في أمراض الجهاز الهضمي' },
    ['gastro', 'gastroenterologue', 'gastro-enterologue', 'hepato-gastro-enterologie', 'hepatologie', 'gastroenterologist'],
    ['GI'], 'pill'),
  S('ENDOCRINOLOGY', 'MEDICAL',
    { fr: 'Endocrinologie-diabétologie', en: 'Endocrinology and diabetology', ar: 'الغدد الصماء والسكري' },
    { fr: 'Endocrinologue', en: 'Endocrinologist', ar: 'طبيب مختص في الغدد والسكري' },
    ['endocrinologue', 'endocrino', 'diabetologue', 'diabetologie', 'endocrinologie', 'endocrinologist'],
    ['DIABETES', 'THYROID'], 'droplet'),
  S('NEPHROLOGY', 'MEDICAL',
    { fr: 'Néphrologie', en: 'Nephrology', ar: 'أمراض الكلى' },
    { fr: 'Néphrologue', en: 'Nephrologist', ar: 'طبيب مختص في أمراض الكلى' },
    ['nephrologue', 'nephro', 'nephrologist', 'hemodialyse'],
    ['KIDNEY'], 'bean'),
  S('NEUROLOGY', 'MEDICAL',
    { fr: 'Neurologie', en: 'Neurology', ar: 'طب الأعصاب' },
    { fr: 'Neurologue', en: 'Neurologist', ar: 'طبيب مختص في الأعصاب' },
    ['neurologue', 'neuro', 'neurologist'],
    ['NEURO'], 'brain'),
  S('RHEUMATOLOGY', 'MEDICAL',
    { fr: 'Rhumatologie', en: 'Rheumatology', ar: 'أمراض المفاصل والروماتيزم' },
    { fr: 'Rhumatologue', en: 'Rheumatologist', ar: 'طبيب مختص في أمراض المفاصل' },
    ['rhumatologue', 'rhumato', 'rheumatologist'],
    ['MSK'], 'bone'),
  S('HEMATOLOGY', 'MEDICAL',
    { fr: 'Hématologie', en: 'Hematology', ar: 'أمراض الدم' },
    { fr: 'Hématologue', en: 'Hematologist', ar: 'طبيب مختص في أمراض الدم' },
    ['hematologue', 'hemato', 'hematologist'],
    ['ONCO'], 'droplets'),
  S('ONCOLOGY', 'MEDICAL',
    { fr: 'Oncologie médicale', en: 'Medical oncology', ar: 'طب الأورام' },
    { fr: 'Oncologue', en: 'Oncologist', ar: 'طبيب مختص في الأورام' },
    ['MEDICAL_ONCOLOGY', 'oncologue', 'oncologie', 'cancerologie', 'cancerologue', 'oncologist'],
    ['ONCO'], 'ribbon'),
  S('RADIOTHERAPY', 'MEDICAL',
    { fr: 'Radiothérapie', en: 'Radiation oncology', ar: 'العلاج بالأشعة' },
    { fr: 'Radiothérapeute', en: 'Radiation oncologist', ar: 'طبيب مختص في العلاج بالأشعة' },
    ['radiotherapeute', 'oncologie radiotherapie', 'radiation oncology'],
    ['ONCO'], 'radiation', 'ONCOLOGY'),
  S('INFECTIOUS_DISEASE', 'MEDICAL',
    { fr: 'Maladies infectieuses', en: 'Infectious diseases', ar: 'الأمراض المعدية' },
    { fr: 'Infectiologue', en: 'Infectious disease specialist', ar: 'طبيب مختص في الأمراض المعدية' },
    ['infectiologue', 'infectiologie', 'maladies infectieuses'],
    [], 'bug'),
  S('DERMATOLOGY', 'MEDICAL',
    { fr: 'Dermatologie', en: 'Dermatology', ar: 'الأمراض الجلدية' },
    { fr: 'Dermatologue', en: 'Dermatologist', ar: 'طبيب مختص في الأمراض الجلدية' },
    ['dermatologue', 'dermato', 'dermatologie-venerologie', 'dermatologist'],
    ['SKIN'], 'scan-face'),
  S('ALLERGOLOGY', 'MEDICAL',
    { fr: 'Allergologie', en: 'Allergology', ar: 'طب الحساسية' },
    { fr: 'Allergologue', en: 'Allergist', ar: 'طبيب مختص في الحساسية' },
    ['allergologue', 'allergist', 'immunologie clinique'],
    ['LUNG', 'SKIN'], 'flower'),
  S('PHYSICAL_MEDICINE', 'MEDICAL',
    { fr: 'Médecine physique et réadaptation', en: 'Physical medicine and rehabilitation', ar: 'الطب الفيزيائي وإعادة التأهيل' },
    { fr: 'Médecin rééducateur', en: 'Rehabilitation physician', ar: 'طبيب مختص في إعادة التأهيل' },
    ['mpr', 'reeducation fonctionnelle', 'medecine physique', 'readaptation'],
    ['MSK', 'SESSIONS'], 'accessibility'),
  S('NUCLEAR_MEDICINE', 'MEDICAL',
    { fr: 'Médecine nucléaire', en: 'Nuclear medicine', ar: 'الطب النووي' },
    { fr: 'Médecin nucléaire', en: 'Nuclear medicine physician', ar: 'طبيب مختص في الطب النووي' },
    ['medecine nucleaire', 'scintigraphie'],
    [], 'atom'),
  S('INTENSIVE_CARE', 'MEDICAL',
    { fr: 'Réanimation', en: 'Intensive care', ar: 'الإنعاش' },
    { fr: 'Réanimateur', en: 'Intensivist', ar: 'طبيب إنعاش' },
    ['reanimation', 'reanimateur', 'soins intensifs', 'icu'],
    [], 'monitor-heart'),
  S('ANESTHESIOLOGY', 'MEDICAL',
    { fr: 'Anesthésie-réanimation', en: 'Anesthesiology', ar: 'التخدير والإنعاش' },
    { fr: 'Anesthésiste', en: 'Anesthesiologist', ar: 'طبيب تخدير' },
    ['anesthesiste', 'anesthesie', 'anesthesie reanimation', 'anesthesiologist'],
    ['SURGERY'], 'syringe'),

  // ─── SURGICAL ────────────────────────────────────────────
  S('GENERAL_SURGERY', 'SURGICAL',
    { fr: 'Chirurgie générale', en: 'General surgery', ar: 'الجراحة العامة' },
    { fr: 'Chirurgien généraliste', en: 'General surgeon', ar: 'جراح عام' },
    ['chirurgien', 'chirurgie', 'chirurgie viscerale', 'chirurgie digestive', 'general surgeon'],
    ['SURGERY'], 'scissors'),
  S('ORTHOPEDICS', 'SURGICAL',
    { fr: 'Chirurgie orthopédique et traumatologie', en: 'Orthopedic surgery', ar: 'جراحة العظام والمفاصل' },
    { fr: 'Chirurgien orthopédiste', en: 'Orthopedic surgeon', ar: 'جراح العظام' },
    ['orthopediste', 'orthopedie', 'traumatologie', 'traumatologue', 'chirurgie orthopedique', 'orthopedic surgeon'],
    ['MSK', 'SURGERY'], 'bone'),
  S('NEUROSURGERY', 'SURGICAL',
    { fr: 'Neurochirurgie', en: 'Neurosurgery', ar: 'جراحة الأعصاب' },
    { fr: 'Neurochirurgien', en: 'Neurosurgeon', ar: 'جراح الأعصاب' },
    ['neurochirurgien', 'neurosurgeon'],
    ['NEURO', 'SURGERY'], 'brain'),
  S('CARDIAC_SURGERY', 'SURGICAL',
    { fr: 'Chirurgie cardiaque', en: 'Cardiac surgery', ar: 'جراحة القلب' },
    { fr: 'Chirurgien cardiaque', en: 'Cardiac surgeon', ar: 'جراح القلب' },
    ['chirurgie cardio-vasculaire', 'chirurgien cardiaque', 'cardiac surgeon'],
    ['CARDIO', 'SURGERY'], 'heart'),
  S('THORACIC_SURGERY', 'SURGICAL',
    { fr: 'Chirurgie thoracique', en: 'Thoracic surgery', ar: 'جراحة الصدر' },
    { fr: 'Chirurgien thoracique', en: 'Thoracic surgeon', ar: 'جراح الصدر' },
    ['chirurgien thoracique', 'thoracic surgeon'],
    ['LUNG', 'SURGERY'], 'wind'),
  S('VASCULAR_SURGERY', 'SURGICAL',
    { fr: 'Chirurgie vasculaire', en: 'Vascular surgery', ar: 'جراحة الأوعية الدموية' },
    { fr: 'Chirurgien vasculaire', en: 'Vascular surgeon', ar: 'جراح الأوعية الدموية' },
    ['chirurgien vasculaire', 'angiologie', 'angiologue', 'phlebologie', 'phlebologue'],
    ['SURGERY'], 'git-branch'),
  S('PLASTIC_SURGERY', 'SURGICAL',
    { fr: 'Chirurgie plastique et esthétique', en: 'Plastic surgery', ar: 'الجراحة التجميلية والترميمية' },
    { fr: 'Chirurgien plasticien', en: 'Plastic surgeon', ar: 'جراح تجميل' },
    ['chirurgien plasticien', 'chirurgie esthetique', 'chirurgie plastique', 'plastic surgeon'],
    ['SKIN', 'SURGERY'], 'sparkles'),
  S('UROLOGY', 'SURGICAL',
    { fr: 'Urologie', en: 'Urology', ar: 'جراحة المسالك البولية' },
    { fr: 'Urologue', en: 'Urologist', ar: 'طبيب مختص في المسالك البولية' },
    ['urologue', 'uro', 'andrologie', 'urologist'],
    ['URO', 'SURGERY'], 'droplet'),
  S('PEDIATRIC_SURGERY', 'SURGICAL',
    { fr: 'Chirurgie pédiatrique', en: 'Pediatric surgery', ar: 'جراحة الأطفال' },
    { fr: 'Chirurgien pédiatre', en: 'Pediatric surgeon', ar: 'جراح أطفال' },
    ['chirurgien pediatre', 'chirurgie infantile', 'pediatric surgeon'],
    ['SURGERY', 'GROWTH'], 'baby'),
  S('MAXILLOFACIAL_SURGERY', 'SURGICAL',
    { fr: 'Chirurgie maxillo-faciale', en: 'Maxillofacial surgery', ar: 'جراحة الوجه والفكين' },
    { fr: 'Chirurgien maxillo-facial', en: 'Maxillofacial surgeon', ar: 'جراح الوجه والفكين' },
    ['maxillo-facial', 'maxillofacial', 'stomatologie', 'stomatologue'],
    ['SURGERY'], 'smile'),

  // ─── SENSORY ─────────────────────────────────────────────
  S('OPHTHALMOLOGY', 'SENSORY',
    { fr: 'Ophtalmologie', en: 'Ophthalmology', ar: 'طب العيون' },
    { fr: 'Ophtalmologue', en: 'Ophthalmologist', ar: 'طبيب العيون' },
    ['ophtalmologue', 'ophtalmo', 'oculiste', 'ophthalmologist'],
    ['EYE'], 'eye'),
  S('ORL', 'SENSORY',
    { fr: 'Oto-rhino-laryngologie (ORL)', en: 'Ear, nose and throat (ENT)', ar: 'طب الأنف والأذن والحنجرة' },
    { fr: 'ORL', en: 'ENT specialist', ar: 'طبيب الأنف والأذن والحنجرة' },
    ['oto-rhino-laryngologiste', 'otorhinolaryngologie', 'oto-rhino', 'ent', 'otolaryngology'],
    ['ENT'], 'ear'),

  // ─── WOMEN & CHILDREN ────────────────────────────────────
  S('GYNECOLOGY', 'WOMEN_CHILD',
    { fr: 'Gynécologie-obstétrique', en: 'Obstetrics and gynecology', ar: 'أمراض النساء والتوليد' },
    { fr: 'Gynécologue-obstétricien', en: 'Obstetrician-gynecologist', ar: 'طبيب أمراض النساء والتوليد' },
    ['gynecologue', 'gyneco', 'gynecologie', 'obstetrique', 'obstetricien', 'gynecologist', 'obgyn'],
    ['PREGNANCY', 'GYNECOLOGY'], 'venus'),
  S('PEDIATRICS', 'WOMEN_CHILD',
    { fr: 'Pédiatrie', en: 'Pediatrics', ar: 'طب الأطفال' },
    { fr: 'Pédiatre', en: 'Pediatrician', ar: 'طبيب أطفال' },
    ['pediatre', 'pedia', 'pediatrician'],
    ['GROWTH', 'VACCINES', 'NEONATAL', 'DEVELOPMENT'], 'baby'),
  S('NEONATOLOGY', 'WOMEN_CHILD',
    { fr: 'Néonatologie', en: 'Neonatology', ar: 'طب حديثي الولادة' },
    { fr: 'Néonatologue', en: 'Neonatologist', ar: 'طبيب حديثي الولادة' },
    ['neonatologue', 'neonatalogie', 'neonatologist'],
    [], 'baby', 'PEDIATRICS'),

  // ─── MENTAL HEALTH ───────────────────────────────────────
  S('PSYCHIATRY', 'MENTAL',
    { fr: 'Psychiatrie', en: 'Psychiatry', ar: 'الطب النفسي' },
    { fr: 'Psychiatre', en: 'Psychiatrist', ar: 'طبيب نفسي' },
    ['psychiatre', 'psychiatrist'],
    ['MENTAL'], 'brain-circuit'),
  S('CHILD_PSYCHIATRY', 'MENTAL',
    { fr: 'Pédopsychiatrie', en: 'Child psychiatry', ar: 'الطب النفسي للأطفال' },
    { fr: 'Pédopsychiatre', en: 'Child psychiatrist', ar: 'طبيب نفسي للأطفال' },
    ['pedopsychiatre', 'pedopsychiatrie', 'child psychiatrist'],
    [], 'brain-circuit', 'PSYCHIATRY'),

  // ─── DIAGNOSTIC ──────────────────────────────────────────
  S('RADIOLOGY', 'DIAGNOSTIC',
    { fr: 'Radiologie et imagerie médicale', en: 'Radiology', ar: 'الأشعة والتصوير الطبي' },
    { fr: 'Radiologue', en: 'Radiologist', ar: 'طبيب أشعة' },
    ['radiologue', 'radiologie', 'imagerie', 'imagerie medicale', 'radiologist'],
    [], 'scan'),
  S('CLINICAL_BIOLOGY', 'DIAGNOSTIC',
    { fr: 'Biologie clinique', en: 'Clinical biology', ar: 'البيولوجيا السريرية' },
    { fr: 'Biologiste', en: 'Clinical biologist', ar: 'طبيب بيولوجي' },
    ['biologiste', 'biologie', 'biologie medicale', 'laboratoire', 'medecin biologiste', 'microbiologie', 'biochimie'],
    [], 'flask-conical'),
  S('PATHOLOGY', 'DIAGNOSTIC',
    { fr: 'Anatomie pathologique', en: 'Pathology', ar: 'التشريح المرضي' },
    { fr: 'Anatomopathologiste', en: 'Pathologist', ar: 'طبيب التشريح المرضي' },
    ['anatomopathologie', 'anatomopathologiste', 'anapath', 'pathologist'],
    [], 'microscope'),
  S('GENETICS', 'DIAGNOSTIC',
    { fr: 'Génétique médicale', en: 'Medical genetics', ar: 'علم الوراثة الطبية' },
    { fr: 'Généticien', en: 'Geneticist', ar: 'طبيب مختص في علم الوراثة' },
    ['geneticien', 'genetique', 'geneticist'],
    [], 'dna'),

  // ─── DENTAL ──────────────────────────────────────────────
  S('DENTAL', 'DENTAL',
    { fr: 'Médecine dentaire', en: 'Dentistry', ar: 'طب الأسنان' },
    { fr: 'Chirurgien-dentiste', en: 'Dentist', ar: 'طبيب أسنان' },
    ['DENTISTRY', 'dentiste', 'chirurgien dentiste', 'chirurgien-dentiste', 'medecin dentiste', 'dentist', 'dentaire'],
    ['TOOTH_MAP', 'DENTAL_CARE'], 'smile'),
  S('ORTHODONTICS', 'DENTAL',
    { fr: 'Orthodontie', en: 'Orthodontics', ar: 'تقويم الأسنان' },
    { fr: 'Orthodontiste', en: 'Orthodontist', ar: 'طبيب تقويم الأسنان' },
    ['orthodontiste', 'orthodontist', 'odf'],
    [], 'smile', 'DENTAL'),
  S('PERIODONTOLOGY', 'DENTAL',
    { fr: 'Parodontologie', en: 'Periodontology', ar: 'أمراض اللثة' },
    { fr: 'Parodontiste', en: 'Periodontist', ar: 'طبيب أمراض اللثة' },
    ['parodontiste', 'parodontologie', 'periodontist'],
    [], 'smile', 'DENTAL'),
  S('ORAL_SURGERY', 'DENTAL',
    { fr: 'Chirurgie buccale', en: 'Oral surgery', ar: 'جراحة الفم' },
    { fr: 'Chirurgien oral', en: 'Oral surgeon', ar: 'جراح الفم' },
    ['chirurgie orale', 'implantologie', 'implantologue', 'oral surgeon'],
    [], 'smile', 'DENTAL'),
  S('PEDODONTICS', 'DENTAL',
    { fr: 'Odontologie pédiatrique', en: 'Pediatric dentistry', ar: 'طب أسنان الأطفال' },
    { fr: 'Pédodontiste', en: 'Pediatric dentist', ar: 'طبيب أسنان الأطفال' },
    ['pedodontie', 'pedodontiste', 'pediatric dentist'],
    [], 'smile', 'DENTAL'),
  S('DENTAL_PROSTHETICS', 'DENTAL',
    { fr: 'Prothèse dentaire', en: 'Prosthodontics', ar: 'تركيبات الأسنان' },
    { fr: 'Prothésiste dentaire', en: 'Prosthodontist', ar: 'طبيب تركيبات الأسنان' },
    ['prothese', 'prothesiste', 'prosthodontist'],
    [], 'smile', 'DENTAL'),

  // ─── PARAMEDICAL ─────────────────────────────────────────
  S('PHYSIOTHERAPY', 'PARAMEDICAL',
    { fr: 'Kinésithérapie', en: 'Physiotherapy', ar: 'العلاج الطبيعي' },
    { fr: 'Kinésithérapeute', en: 'Physiotherapist', ar: 'مختص في العلاج الطبيعي' },
    ['kine', 'kinesitherapeute', 'kinesitherapie', 'physiotherapeute', 'physiotherapist'],
    ['MSK', 'SESSIONS'], 'person-standing'),
  S('SPEECH_THERAPY', 'PARAMEDICAL',
    { fr: 'Orthophonie', en: 'Speech therapy', ar: 'تقويم النطق' },
    { fr: 'Orthophoniste', en: 'Speech therapist', ar: 'مختص في تقويم النطق' },
    ['orthophoniste', 'speech therapist', 'logopedie'],
    ['SESSIONS'], 'message-circle'),
  S('PSYCHOLOGY', 'PARAMEDICAL',
    { fr: 'Psychologie clinique', en: 'Clinical psychology', ar: 'علم النفس العيادي' },
    { fr: 'Psychologue', en: 'Psychologist', ar: 'أخصائي نفساني' },
    ['psychologue', 'psychologue clinicien', 'psychotherapeute', 'psychologist'],
    ['MENTAL', 'SESSIONS'], 'brain-circuit'),
  S('MIDWIFE', 'PARAMEDICAL',
    { fr: 'Sage-femme', en: 'Midwifery', ar: 'القبالة' },
    { fr: 'Sage-femme', en: 'Midwife', ar: 'قابلة' },
    ['sage femme', 'sage-femme', 'maieuticien', 'midwife'],
    ['PREGNANCY'], 'venus'),
  S('NUTRITION', 'PARAMEDICAL',
    { fr: 'Nutrition et diététique', en: 'Nutrition and dietetics', ar: 'التغذية والحمية' },
    { fr: 'Diététicien nutritionniste', en: 'Dietitian', ar: 'أخصائي تغذية' },
    ['dieteticien', 'nutritionniste', 'dietetique', 'nutrition', 'dietitian', 'nutritionist'],
    ['NUTRITION'], 'apple'),
  S('ORTHOPTICS', 'PARAMEDICAL',
    { fr: 'Orthoptie', en: 'Orthoptics', ar: 'تقويم البصر' },
    { fr: 'Orthoptiste', en: 'Orthoptist', ar: 'مختص في تقويم البصر' },
    ['orthoptiste', 'orthoptist'],
    ['EYE'], 'eye'),
];

/** Every catalog key, for validation (IsIn). */
export const SPECIALTY_KEYS: string[] = SPECIALTIES.map((s) => s.key);
