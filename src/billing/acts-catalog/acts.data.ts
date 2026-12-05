import type { L3, SpecialtyGroup } from 'src/specialty/catalog/specialties.data';

/**
 * Common acts per specialty: the suggestions shown when someone types an act that is not
 * in the facility's tariff list yet. No prices here — every facility sets its own; picking a
 * suggestion only fixes the standard name and code, so the tariff list stays consistent.
 *
 * `for` holds specialty keys and/or whole groups written "@GROUP" (e.g. "@MEDICAL").
 */
export interface ActDef {
  code: string;
  label: L3;
  for: string[];
  /** Extra data for a module, e.g. the dental plan phase. */
  meta?: Record<string, unknown>;
}

const A = (code: string, fr: string, en: string, ar: string, forKeys: string[], meta?: Record<string, unknown>): ActDef => ({
  code,
  label: { fr, en, ar },
  for: forKeys,
  ...(meta ? { meta } : {}),
});

/** Every doctor who sees patients in consultation. */
const DOCTORS = ['@GENERAL', '@MEDICAL', '@SURGICAL', '@SENSORY', '@WOMEN_CHILD', '@MENTAL'];
const DENTISTS = ['@DENTAL'];
const SURGEONS = ['@SURGICAL'];

export const ACTS: ActDef[] = [
  // ── every doctor ──
  A('CONS', 'Consultation', 'Consultation', 'فحص طبي', DOCTORS),
  A('CONS_CTRL', 'Consultation de contrôle', 'Follow-up visit', 'فحص مراقبة', DOCTORS),
  A('CONS_URG', 'Consultation en urgence', 'Emergency consultation', 'فحص استعجالي', DOCTORS),
  A('VISITE_DOM', 'Visite à domicile', 'Home visit', 'زيارة منزلية', ['@GENERAL', 'PEDIATRICS', 'GERIATRICS', 'INTERNAL_MEDICINE']),
  A('CERTIFICAT', 'Certificat médical', 'Medical certificate', 'شهادة طبية', DOCTORS),
  A('TELECONSULT', 'Téléconsultation', 'Teleconsultation', 'استشارة عن بعد', DOCTORS),
  A('INJECTION', 'Injection', 'Injection', 'حقنة', ['@GENERAL', 'INTERNAL_MEDICINE', 'PEDIATRICS', 'RHEUMATOLOGY']),
  A('PANSEMENT', 'Pansement', 'Wound dressing', 'تضميد', ['@GENERAL', ...SURGEONS, 'DERMATOLOGY']),
  A('SUTURE', 'Suture de plaie', 'Wound suture', 'خياطة جرح', ['@GENERAL', ...SURGEONS, 'DERMATOLOGY']),
  A('ABLATION_FILS', 'Ablation des fils', 'Suture removal', 'نزع الخيوط', ['@GENERAL', ...SURGEONS, 'DERMATOLOGY']),
  A('NEBULISATION', 'Nébulisation', 'Nebulization', 'استنشاق بالبخاخ', ['@GENERAL', 'PEDIATRICS', 'PULMONOLOGY', 'ALLERGOLOGY']),
  A('GLYCEMIE_CAP', 'Glycémie capillaire', 'Capillary glucose test', 'قياس السكر الشعري', ['@GENERAL', 'ENDOCRINOLOGY', 'INTERNAL_MEDICINE']),
  A('ECG', 'Électrocardiogramme (ECG)', 'Electrocardiogram (ECG)', 'تخطيط القلب', ['@GENERAL', 'CARDIOLOGY', 'INTERNAL_MEDICINE', 'OCCUPATIONAL_MEDICINE', 'SPORTS_MEDICINE', 'ANESTHESIOLOGY']),

  // ── cardiology ──
  A('ECHO_CARDIO', 'Échocardiographie transthoracique', 'Transthoracic echocardiography', 'تصوير القلب بالصدى', ['CARDIOLOGY']),
  A('ECHO_DOPPLER_VASC', 'Écho-Doppler vasculaire', 'Vascular Doppler ultrasound', 'دوبلر الأوعية', ['CARDIOLOGY', 'VASCULAR_SURGERY']),
  A('HOLTER_ECG', 'Holter ECG 24 h', '24-hour Holter ECG', 'هولتر تخطيط القلب 24 ساعة', ['CARDIOLOGY']),
  A('MAPA', 'Holter tensionnel (MAPA)', 'Ambulatory blood pressure monitoring', 'هولتر ضغط الدم', ['CARDIOLOGY', 'NEPHROLOGY']),
  A('EPREUVE_EFFORT', "Épreuve d'effort", 'Exercise stress test', 'اختبار الجهد', ['CARDIOLOGY', 'SPORTS_MEDICINE']),
  A('CONTROLE_PACEMAKER', 'Contrôle de pacemaker', 'Pacemaker check', 'مراقبة منظم ضربات القلب', ['CARDIOLOGY']),

  // ── pulmonology / allergy ──
  A('SPIROMETRIE', 'Spirométrie (EFR)', 'Spirometry', 'قياس التنفس', ['PULMONOLOGY', 'ALLERGOLOGY', 'OCCUPATIONAL_MEDICINE']),
  A('TEST_REVERSIBILITE', 'Test de réversibilité', 'Bronchodilator reversibility test', 'اختبار قابلية الانعكاس', ['PULMONOLOGY']),
  A('POLYGRAPHIE', 'Polygraphie ventilatoire', 'Sleep polygraphy', 'تخطيط النوم التنفسي', ['PULMONOLOGY', 'NEUROLOGY']),
  A('OXYMETRIE_NOCT', 'Oxymétrie nocturne', 'Overnight oximetry', 'قياس الأكسجين الليلي', ['PULMONOLOGY']),
  A('TESTS_CUTANES', 'Tests cutanés allergologiques (prick-tests)', 'Skin prick tests', 'اختبارات الحساسية الجلدية', ['ALLERGOLOGY', 'PULMONOLOGY', 'DERMATOLOGY']),
  A('DESENSIBILISATION', 'Séance de désensibilisation', 'Allergen immunotherapy session', 'جلسة إزالة التحسس', ['ALLERGOLOGY']),

  // ── gastroenterology ──
  A('FOGD', 'Fibroscopie œso-gastro-duodénale', 'Upper GI endoscopy', 'تنظير المعدة', ['GASTROENTEROLOGY']),
  A('COLOSCOPIE', 'Coloscopie', 'Colonoscopy', 'تنظير القولون', ['GASTROENTEROLOGY']),
  A('RECTOSCOPIE', 'Rectoscopie', 'Rectoscopy', 'تنظير المستقيم', ['GASTROENTEROLOGY', 'GENERAL_SURGERY']),
  A('ECHO_ABDO', 'Échographie abdominale', 'Abdominal ultrasound', 'تصوير البطن بالصدى', ['GASTROENTEROLOGY', 'INTERNAL_MEDICINE', 'GENERAL_SURGERY', 'UROLOGY', 'NEPHROLOGY']),
  A('FIBROSCAN', 'Élastométrie hépatique (FibroScan)', 'Liver elastography', 'قياس مرونة الكبد', ['GASTROENTEROLOGY', 'INFECTIOUS_DISEASE']),

  // ── endocrinology / nutrition ──
  A('ECHO_THYROIDE', 'Échographie thyroïdienne', 'Thyroid ultrasound', 'تصوير الغدة الدرقية بالصدى', ['ENDOCRINOLOGY', 'ORL']),
  A('CYTOPONCTION', 'Cytoponction thyroïdienne', 'Thyroid fine-needle aspiration', 'خزعة الغدة الدرقية بالإبرة', ['ENDOCRINOLOGY']),
  A('EDUC_DIABETE', 'Éducation thérapeutique (diabète)', 'Diabetes education session', 'جلسة تثقيف علاجي للسكري', ['ENDOCRINOLOGY', 'NUTRITION', '@GENERAL']),
  A('POSE_CAPTEUR', 'Pose de capteur de glucose', 'Glucose sensor placement', 'تركيب مستشعر السكر', ['ENDOCRINOLOGY']),
  A('BILAN_NUTRI', 'Bilan nutritionnel', 'Nutritional assessment', 'تقييم غذائي', ['NUTRITION', 'ENDOCRINOLOGY']),
  A('SUIVI_NUTRI', 'Consultation de suivi diététique', 'Dietary follow-up', 'متابعة غذائية', ['NUTRITION']),
  A('IMPEDANCEMETRIE', 'Impédancemétrie', 'Body composition analysis', 'تحليل مكونات الجسم', ['NUTRITION', 'ENDOCRINOLOGY', 'SPORTS_MEDICINE']),

  // ── nephrology / urology ──
  A('ECHO_RENALE', 'Échographie rénale et vésicale', 'Kidney and bladder ultrasound', 'تصوير الكلى والمثانة بالصدى', ['NEPHROLOGY', 'UROLOGY']),
  A('SEANCE_DIALYSE', 'Séance d’hémodialyse', 'Hemodialysis session', 'جلسة غسيل الكلى', ['NEPHROLOGY']),
  A('ECHO_PROSTATE', 'Échographie prostatique', 'Prostate ultrasound', 'تصوير البروستاتا بالصدى', ['UROLOGY']),
  A('DEBITMETRIE', 'Débitmétrie urinaire', 'Uroflowmetry', 'قياس تدفق البول', ['UROLOGY']),
  A('SONDAGE', 'Sondage vésical', 'Urinary catheterization', 'تركيب قسطرة بولية', ['UROLOGY', '@GENERAL']),
  A('CYSTOSCOPIE', 'Cystoscopie', 'Cystoscopy', 'تنظير المثانة', ['UROLOGY']),
  A('CIRCONCISION', 'Circoncision', 'Circumcision', 'ختان', ['UROLOGY', 'PEDIATRIC_SURGERY', 'GENERAL_SURGERY']),

  // ── neurology / psychiatry / psychology ──
  A('EEG', 'Électroencéphalogramme (EEG)', 'Electroencephalogram (EEG)', 'تخطيط الدماغ', ['NEUROLOGY', 'CHILD_PSYCHIATRY']),
  A('EMG', 'Électromyogramme (EMG)', 'Electromyography (EMG)', 'تخطيط العضلات', ['NEUROLOGY', 'PHYSICAL_MEDICINE', 'RHEUMATOLOGY']),
  A('TESTS_COGNITIFS', 'Évaluation cognitive (MMSE / MoCA)', 'Cognitive assessment (MMSE / MoCA)', 'تقييم معرفي', ['NEUROLOGY', 'GERIATRICS', 'PSYCHIATRY']),
  A('INJ_TOXINE', 'Injection de toxine botulique', 'Botulinum toxin injection', 'حقن البوتوكس', ['NEUROLOGY', 'PHYSICAL_MEDICINE', 'DERMATOLOGY', 'PLASTIC_SURGERY']),
  A('PSYCHOTHERAPIE', 'Séance de psychothérapie', 'Psychotherapy session', 'جلسة علاج نفسي', ['PSYCHIATRY', 'CHILD_PSYCHIATRY', 'PSYCHOLOGY']),
  A('BILAN_PSY', 'Bilan psychologique', 'Psychological assessment', 'تقييم نفسي', ['PSYCHOLOGY', 'CHILD_PSYCHIATRY']),
  A('TESTS_PSYCHO', 'Tests psychométriques', 'Psychometric testing', 'اختبارات قياس نفسي', ['PSYCHOLOGY', 'PSYCHIATRY', 'CHILD_PSYCHIATRY']),
  A('THERAPIE_FAMILLE', 'Thérapie familiale / de couple', 'Family or couple therapy', 'علاج أسري / زوجي', ['PSYCHOLOGY', 'PSYCHIATRY']),

  // ── rheumatology / orthopedics / physical medicine ──
  A('INFILTRATION', 'Infiltration articulaire', 'Joint injection', 'حقن المفصل', ['RHEUMATOLOGY', 'ORTHOPEDICS', 'PHYSICAL_MEDICINE', 'SPORTS_MEDICINE']),
  A('PONCTION_ART', 'Ponction articulaire', 'Joint aspiration', 'بزل المفصل', ['RHEUMATOLOGY', 'ORTHOPEDICS']),
  A('ECHO_OSTEO', 'Échographie ostéo-articulaire', 'Musculoskeletal ultrasound', 'تصوير المفاصل بالصدى', ['RHEUMATOLOGY', 'ORTHOPEDICS', 'SPORTS_MEDICINE', 'PHYSICAL_MEDICINE']),
  A('PLATRE', 'Confection de plâtre / résine', 'Cast application', 'وضع جبيرة', ['ORTHOPEDICS', '@GENERAL', 'PEDIATRIC_SURGERY']),
  A('ABLATION_PLATRE', 'Ablation de plâtre', 'Cast removal', 'نزع الجبيرة', ['ORTHOPEDICS', 'PEDIATRIC_SURGERY']),
  A('ATTELLE', "Pose d'attelle", 'Splint application', 'وضع جبيرة مؤقتة', ['ORTHOPEDICS', '@GENERAL', 'SPORTS_MEDICINE']),
  A('REDUCTION_LUX', 'Réduction de luxation', 'Dislocation reduction', 'رد الخلع', ['ORTHOPEDICS', 'EMERGENCY']),
  A('SEANCE_KINE', 'Séance de rééducation', 'Physiotherapy session', 'جلسة علاج طبيعي', ['PHYSIOTHERAPY', 'PHYSICAL_MEDICINE']),
  A('BILAN_KINE', 'Bilan kinésithérapique', 'Physiotherapy assessment', 'تقييم علاج طبيعي', ['PHYSIOTHERAPY', 'PHYSICAL_MEDICINE']),
  A('DRAINAGE_LYMPH', 'Drainage lymphatique', 'Lymphatic drainage', 'تصريف لمفاوي', ['PHYSIOTHERAPY']),
  A('ONDES_CHOC', 'Ondes de choc', 'Shockwave therapy', 'العلاج بالموجات الصادمة', ['PHYSIOTHERAPY', 'PHYSICAL_MEDICINE', 'SPORTS_MEDICINE']),
  A('REEDUC_RESPI', 'Kinésithérapie respiratoire', 'Chest physiotherapy', 'علاج طبيعي تنفسي', ['PHYSIOTHERAPY', 'PEDIATRICS', 'PULMONOLOGY']),

  // ── dermatology / plastic ──
  A('DERMOSCOPIE', 'Dermoscopie', 'Dermoscopy', 'فحص الجلد بالمنظار', ['DERMATOLOGY']),
  A('CRYOTHERAPIE', 'Cryothérapie', 'Cryotherapy', 'العلاج بالتبريد', ['DERMATOLOGY', '@GENERAL']),
  A('BIOPSIE_CUT', 'Biopsie cutanée', 'Skin biopsy', 'خزعة جلدية', ['DERMATOLOGY', 'PLASTIC_SURGERY']),
  A('EXERESE_LESION', 'Exérèse de lésion cutanée', 'Skin lesion excision', 'استئصال آفة جلدية', ['DERMATOLOGY', 'PLASTIC_SURGERY', 'GENERAL_SURGERY']),
  A('ELECTROCOAG', 'Électrocoagulation', 'Electrocautery', 'الكي الكهربائي', ['DERMATOLOGY']),
  A('LASER', 'Séance de laser', 'Laser session', 'جلسة ليزر', ['DERMATOLOGY', 'PLASTIC_SURGERY', 'OPHTHALMOLOGY']),
  A('PEELING', 'Peeling', 'Chemical peel', 'تقشير كيميائي', ['DERMATOLOGY', 'PLASTIC_SURGERY']),
  A('INJ_ACIDE_HYAL', "Injection d'acide hyaluronique", 'Hyaluronic acid filler', 'حقن حمض الهيالورونيك', ['DERMATOLOGY', 'PLASTIC_SURGERY']),
  A('PHOTOTHERAPIE', 'Séance de photothérapie', 'Phototherapy session', 'جلسة علاج بالضوء', ['DERMATOLOGY']),

  // ── ophthalmology / orthoptics ──
  A('REFRACTION', 'Mesure de la réfraction', 'Refraction', 'قياس الانكسار', ['OPHTHALMOLOGY', 'ORTHOPTICS']),
  A('FOND_OEIL', "Fond d'œil", 'Fundus examination', 'فحص قاع العين', ['OPHTHALMOLOGY', 'ENDOCRINOLOGY']),
  A('TONOMETRIE', 'Tonométrie (pression oculaire)', 'Tonometry (eye pressure)', 'قياس ضغط العين', ['OPHTHALMOLOGY']),
  A('CHAMP_VISUEL', 'Champ visuel', 'Visual field test', 'فحص مجال الرؤية', ['OPHTHALMOLOGY', 'NEUROLOGY']),
  A('OCT', 'OCT (tomographie en cohérence optique)', 'OCT scan', 'التصوير المقطعي البصري', ['OPHTHALMOLOGY']),
  A('BIOMETRIE', 'Biométrie oculaire', 'Ocular biometry', 'قياس أبعاد العين', ['OPHTHALMOLOGY']),
  A('ANGIOGRAPHIE_RET', 'Angiographie rétinienne', 'Retinal angiography', 'تصوير الأوعية الشبكية', ['OPHTHALMOLOGY']),
  A('IVT', 'Injection intravitréenne', 'Intravitreal injection', 'حقن داخل الجسم الزجاجي', ['OPHTHALMOLOGY']),
  A('BILAN_ORTHOPTIQUE', 'Bilan orthoptique', 'Orthoptic assessment', 'تقييم تقويم البصر', ['ORTHOPTICS', 'OPHTHALMOLOGY']),
  A('REEDUC_ORTHOPTIQUE', 'Séance de rééducation orthoptique', 'Orthoptic therapy session', 'جلسة تقويم البصر', ['ORTHOPTICS']),

  // ── ORL ──
  A('AUDIOGRAMME', 'Audiogramme', 'Audiogram', 'تخطيط السمع', ['ORL']),
  A('TYMPANOMETRIE', 'Tympanométrie', 'Tympanometry', 'قياس ضغط الأذن الوسطى', ['ORL']),
  A('NASOFIBROSCOPIE', 'Nasofibroscopie', 'Nasal endoscopy', 'تنظير الأنف', ['ORL']),
  A('LAVAGE_OREILLE', "Lavage d'oreille / extraction de bouchon", 'Ear wax removal', 'غسل الأذن', ['ORL', '@GENERAL']),
  A('CORPS_ETRANGER', 'Extraction de corps étranger', 'Foreign body removal', 'استخراج جسم غريب', ['ORL', 'OPHTHALMOLOGY', 'EMERGENCY', '@GENERAL']),
  A('MECHAGE', 'Méchage nasal (épistaxis)', 'Nasal packing', 'حشو الأنف', ['ORL', 'EMERGENCY']),
  A('BILAN_ORTHOPHONIE', 'Bilan orthophonique', 'Speech therapy assessment', 'تقييم النطق', ['SPEECH_THERAPY', 'ORL']),
  A('SEANCE_ORTHOPHONIE', "Séance d'orthophonie", 'Speech therapy session', 'جلسة تقويم النطق', ['SPEECH_THERAPY']),
  A('BILAN_LANGAGE_ECRIT', 'Bilan du langage écrit (dyslexie)', 'Written language assessment (dyslexia)', 'تقييم اللغة المكتوبة (عسر القراءة)', ['SPEECH_THERAPY']),
  A('REEDUC_DEGLUTITION', 'Rééducation de la déglutition', 'Swallowing therapy', 'إعادة تأهيل البلع', ['SPEECH_THERAPY', 'ORL', 'NEUROLOGY']),

  // ── gynecology / obstetrics / midwife ──
  A('ECHO_PELVIENNE', 'Échographie pelvienne', 'Pelvic ultrasound', 'تصوير الحوض بالصدى', ['GYNECOLOGY', 'MIDWIFE']),
  A('ECHO_OBST', 'Échographie obstétricale', 'Obstetric ultrasound', 'تصوير الحمل بالصدى', ['GYNECOLOGY', 'MIDWIFE']),
  A('ECHO_T1', 'Échographie du 1er trimestre (datation)', 'First-trimester (dating) scan', 'تصوير الثلث الأول', ['GYNECOLOGY']),
  A('ECHO_MORPHO', 'Échographie morphologique', 'Anomaly scan', 'التصوير المورفولوجي', ['GYNECOLOGY']),
  A('CONS_PRENATALE', 'Consultation prénatale', 'Antenatal visit', 'فحص ما قبل الولادة', ['GYNECOLOGY', 'MIDWIFE']),
  A('MONITORING', 'Monitoring fœtal (RCF)', 'Fetal heart monitoring', 'مراقبة نبض الجنين', ['GYNECOLOGY', 'MIDWIFE']),
  A('FROTTIS', 'Frottis cervico-vaginal', 'Pap smear', 'مسحة عنق الرحم', ['GYNECOLOGY', 'MIDWIFE', '@GENERAL']),
  A('POSE_DIU', 'Pose de stérilet (DIU)', 'IUD insertion', 'تركيب اللولب', ['GYNECOLOGY', 'MIDWIFE']),
  A('RETRAIT_DIU', 'Retrait de stérilet', 'IUD removal', 'نزع اللولب', ['GYNECOLOGY', 'MIDWIFE']),
  A('POSE_IMPLANT_CONTRA', "Pose d'implant contraceptif", 'Contraceptive implant insertion', 'تركيب غرسة منع الحمل', ['GYNECOLOGY', 'MIDWIFE']),
  A('COLPOSCOPIE', 'Colposcopie', 'Colposcopy', 'تنظير المهبل', ['GYNECOLOGY']),
  A('MONITORAGE_FOLL', "Monitorage de l'ovulation", 'Follicle monitoring', 'متابعة الإباضة', ['GYNECOLOGY']),
  A('CONS_POSTNATALE', 'Consultation post-natale', 'Postnatal visit', 'فحص ما بعد الولادة', ['GYNECOLOGY', 'MIDWIFE']),
  A('PREP_ACCOUCHEMENT', "Séance de préparation à l'accouchement", 'Childbirth preparation class', 'جلسة تحضير للولادة', ['MIDWIFE', 'GYNECOLOGY']),
  A('REEDUC_PERINEALE', 'Rééducation périnéale', 'Pelvic floor therapy', 'إعادة تأهيل العجان', ['MIDWIFE', 'PHYSIOTHERAPY']),

  // ── pediatrics / neonatology ──
  A('CONS_NOURRISSON', 'Consultation du nourrisson', 'Infant check-up', 'فحص الرضيع', ['PEDIATRICS', 'NEONATOLOGY', '@GENERAL']),
  A('VACCINATION', 'Vaccination', 'Vaccination', 'تلقيح', ['PEDIATRICS', '@GENERAL', 'INFECTIOUS_DISEASE']),
  A('BILAN_CROISSANCE', 'Bilan de croissance', 'Growth assessment', 'تقييم النمو', ['PEDIATRICS', 'ENDOCRINOLOGY']),
  A('DEPISTAGE_NEONATAL', 'Examen du nouveau-né', 'Newborn examination', 'فحص المولود الجديد', ['NEONATOLOGY', 'PEDIATRICS']),
  A('ASPIRATION_NASALE', 'Désobstruction rhino-pharyngée', 'Nasal suction', 'شفط الأنف', ['PEDIATRICS', 'NEONATOLOGY']),

  // ── surgery / anesthesia ──
  A('CONS_PREOP', 'Consultation pré-opératoire', 'Pre-operative consultation', 'فحص ما قبل العملية', [...SURGEONS, 'GYNECOLOGY', 'OPHTHALMOLOGY', 'ORL']),
  A('CONS_ANESTH', "Consultation d'anesthésie", 'Anesthesia consultation', 'فحص التخدير', ['ANESTHESIOLOGY']),
  A('CONS_POSTOP', 'Consultation post-opératoire', 'Post-operative visit', 'فحص ما بعد العملية', [...SURGEONS, 'GYNECOLOGY', 'OPHTHALMOLOGY', 'ORL']),
  A('INCISION_ABCES', "Incision d'abcès", 'Abscess drainage', 'شق الخراج', [...SURGEONS, '@GENERAL', 'DERMATOLOGY']),
  A('ONGLE_INCARNE', 'Traitement d’ongle incarné', 'Ingrown toenail treatment', 'علاج الظفر الغائر', ['GENERAL_SURGERY', '@GENERAL', 'DERMATOLOGY']),
  A('PETITE_CHIR', 'Petite chirurgie (acte ambulatoire)', 'Minor surgery', 'جراحة صغرى', [...SURGEONS, '@GENERAL', 'DERMATOLOGY']),

  // ── oncology / hematology / infectious ──
  A('CURE_CHIMIO', 'Séance de chimiothérapie', 'Chemotherapy session', 'جلسة علاج كيميائي', ['ONCOLOGY', 'HEMATOLOGY']),
  A('SEANCE_RADIO', 'Séance de radiothérapie', 'Radiotherapy session', 'جلسة علاج إشعاعي', ['RADIOTHERAPY']),
  A('MYELOGRAMME', 'Myélogramme', 'Bone marrow aspiration', 'بزل نخاع العظم', ['HEMATOLOGY']),
  A('TRANSFUSION', 'Transfusion', 'Blood transfusion', 'نقل الدم', ['HEMATOLOGY', 'ONCOLOGY', 'INTENSIVE_CARE']),
  A('SAIGNEE', 'Saignée', 'Therapeutic phlebotomy', 'فصادة علاجية', ['HEMATOLOGY']),

  // ── occupational / sports medicine ──
  A('VISITE_EMBAUCHE', "Visite d'embauche", 'Pre-employment check-up', 'فحص التوظيف', ['OCCUPATIONAL_MEDICINE']),
  A('VISITE_PERIODIQUE', 'Visite périodique', 'Periodic check-up', 'فحص دوري', ['OCCUPATIONAL_MEDICINE']),
  A('VISITE_REPRISE', 'Visite de reprise du travail', 'Return-to-work visit', 'فحص العودة إلى العمل', ['OCCUPATIONAL_MEDICINE']),
  A('CERT_SPORT', 'Certificat de non-contre-indication au sport', 'Sports fitness certificate', 'شهادة اللياقة الرياضية', ['SPORTS_MEDICINE', '@GENERAL', 'CARDIOLOGY', 'PEDIATRICS']),

  // ── dental (phase = treatment plan phase) ──
  A('scaling', 'Détartrage', 'Scaling', 'إزالة الجير', DENTISTS, { phase: 1 }),
  A('root_planing', 'Surfaçage radiculaire', 'Root planing', 'تسوية الجذور', DENTISTS, { phase: 1 }),
  A('extraction', 'Extraction', 'Extraction', 'قلع', DENTISTS, { phase: 1 }),
  A('surgical_extraction', 'Extraction chirurgicale', 'Surgical extraction', 'قلع جراحي', [...DENTISTS, 'MAXILLOFACIAL_SURGERY'], { phase: 1 }),
  A('composite', 'Composite', 'Composite', 'حشوة تجميلية', DENTISTS, { phase: 2 }),
  A('amalgam', 'Amalgame', 'Amalgam', 'حشوة أملغم', DENTISTS, { phase: 2 }),
  A('endo_single', 'Endodontie monoradiculée', 'Root canal, single root', 'علاج عصب سن أحادية الجذر', DENTISTS, { phase: 2 }),
  A('endo_multi', 'Endodontie pluriradiculée', 'Root canal, multi-root', 'علاج عصب سن متعددة الجذور', DENTISTS, { phase: 2 }),
  A('inlay_onlay', 'Inlay / onlay', 'Inlay / onlay', 'حشوة مصبوبة', DENTISTS, { phase: 2 }),
  A('implant', 'Implant', 'Implant', 'زرعة', [...DENTISTS, 'MAXILLOFACIAL_SURGERY'], { phase: 3 }),
  A('crown_ceramic', 'Couronne céramo-métallique', 'Porcelain-fused-to-metal crown', 'تاج خزفي معدني', DENTISTS, { phase: 3 }),
  A('crown_zirconia', 'Couronne zircone', 'Zirconia crown', 'تاج زركونيا', DENTISTS, { phase: 3 }),
  A('bridge', 'Bridge', 'Bridge', 'جسر', DENTISTS, { phase: 3 }),
  A('partial_denture', 'Prothèse partielle', 'Partial denture', 'طقم جزئي', DENTISTS, { phase: 3 }),
  A('complete_denture', 'Prothèse complète', 'Complete denture', 'طقم كامل', DENTISTS, { phase: 3 }),
  A('veneer', 'Facette', 'Veneer', 'قشرة', DENTISTS, { phase: 3 }),
  A('whitening', 'Blanchiment', 'Whitening', 'تبييض', DENTISTS, { phase: 4 }),
  A('sealant', 'Scellement de sillons', 'Fissure sealant', 'سد الشقوق', DENTISTS, { phase: 4 }),
  A('night_guard', 'Gouttière', 'Night guard', 'واقي ليلي', DENTISTS, { phase: 4 }),
  A('checkup', 'Contrôle dentaire', 'Dental check-up', 'مراقبة الأسنان', DENTISTS, { phase: 4 }),
  A('dental_xray', 'Radiographie rétro-alvéolaire', 'Periapical X-ray', 'صورة أشعة للسن', DENTISTS, { phase: 1 }),
  A('panoramic', 'Radiographie panoramique', 'Panoramic X-ray', 'صورة بانورامية', DENTISTS, { phase: 1 }),
  A('ortho_consult', "Bilan d'orthodontie", 'Orthodontic assessment', 'تقييم تقويم الأسنان', ['ORTHODONTICS', 'DENTAL'], { phase: 1 }),
  A('ortho_appliance', "Pose d'appareil orthodontique", 'Orthodontic appliance placement', 'تركيب جهاز تقويم', ['ORTHODONTICS'], { phase: 3 }),
  A('ortho_adjust', "Séance d'ajustement orthodontique", 'Orthodontic adjustment', 'جلسة تعديل التقويم', ['ORTHODONTICS'], { phase: 4 }),
  A('pulpotomy', 'Pulpotomie (dent temporaire)', 'Pulpotomy (primary tooth)', 'بتر اللب للسن اللبنية', ['PEDODONTICS', 'DENTAL'], { phase: 2 }),
  A('gum_graft', 'Greffe gingivale', 'Gum graft', 'ترقيع اللثة', ['PERIODONTOLOGY', 'ORAL_SURGERY'], { phase: 3 }),
];
