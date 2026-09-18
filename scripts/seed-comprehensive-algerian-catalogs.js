const { Client } = require('pg');
const dotenv = require('dotenv');

dotenv.config();

const dbConfig = {
  host: process.env.DB_HOST || process.env.GLOBAL_DB_HOST || '127.0.0.1',
  port: parseInt(process.env.DB_PORT || process.env.GLOBAL_DB_PORT || '5432', 10),
  user: process.env.DB_USERNAME || process.env.GLOBAL_DB_USERNAME || 'postgres',
  password: String(process.env.DB_PASSWORD || process.env.GLOBAL_DB_PASSWORD || ''),
  database: process.env.DB_NAME || process.env.GLOBAL_DB_NAME || 'shiffa',
};

// ══════════════════════════════════════════════════════════════════════════════
// 1. LES 26 AFFECTIONS DE LONGUE DURÉE (ALD) OFFICIELLES - CNAS / CASNOS ALGÉRIE
// Décret exécutif n° 97-424 & Arrêtés Ministériels (Prise en charge à 100% Chifa)
// ══════════════════════════════════════════════════════════════════════════════
const ALD_CNAS_LIST = [
  {
    code: 'ALD-01',
    labelFr: 'Accidents vasculaires cérébraux invalidants (Séquelles d’AVC)',
    labelAr: 'الحوادث الوعائية الدماغية المقعدة (مضاعفات السكتة الدماغية)',
    category: 'Neurologie / Vasculaire',
    synonyms: ['AVC', 'hémiplégie', 'séquelle neurologique', 'accident vasculaire cérébral', 'infarctus cérébral'],
    payload: { aldNumber: 1, cnasCoverage: 100, icd10: 'I69' }
  },
  {
    code: 'ALD-02',
    labelFr: 'Insuffisances médullaires et autres cytopénies chroniques (Aplasie médullaire)',
    labelAr: 'قصور النخاع العظمي ونقص الكريات المزمن',
    category: 'Hématologie',
    synonyms: ['aplasie médullaire', 'agranulocytose', 'pancytopénie', 'cytopénie'],
    payload: { aldNumber: 2, cnasCoverage: 100, icd10: 'D61' }
  },
  {
    code: 'ALD-03',
    labelFr: 'Artériopathies chroniques obstructives avec ischémie (AOMI sévère)',
    labelAr: 'اعتلال الشرايين المحيطية الانسدادي المزمن',
    category: 'Cardiologie / Angiologie',
    synonyms: ['AOMI', 'artériopathie', 'claudication', 'gangrène', 'ischémie critique'],
    payload: { aldNumber: 3, cnasCoverage: 100, icd10: 'I73.9' }
  },
  {
    code: 'ALD-04',
    labelFr: 'Bilharziose compliquée (Schistosomiase)',
    labelAr: 'داء البلهارسيا مع مضاعفات',
    category: 'Maladies Infectieuses',
    synonyms: ['bilharziose', 'schistosomiase', 'parasitose hépatique'],
    payload: { aldNumber: 4, cnasCoverage: 100, icd10: 'B65' }
  },
  {
    code: 'ALD-05',
    labelFr: 'Insuffisance cardiaque sévère et cardiopathies décompensées (NYHA III-IV)',
    labelAr: 'قصور القلب الحاد وأمراض القلب اللامعاوضة',
    category: 'Cardiologie',
    synonyms: ['insuffisance cardiaque', 'défaillance cardiaque', 'cardiopathie congestive', 'œdème aigu du poumon'],
    payload: { aldNumber: 5, cnasCoverage: 100, icd10: 'I50' }
  },
  {
    code: 'ALD-06',
    labelFr: 'Maladies coronariennes chroniques (Angor sévère, Post-infarctus, Pontage/Stent)',
    labelAr: 'أمراض الشرايين التاجية المزمنة (الذبحة الصدرية، ما بعد الاحتشاء)',
    category: 'Cardiologie',
    synonyms: ['coronaropathie', 'angor', 'stent', 'infarctus', 'ischémie myocardique', 'pontage'],
    payload: { aldNumber: 6, cnasCoverage: 100, icd10: 'I25' }
  },
  {
    code: 'ALD-07',
    labelFr: 'Troubles du rythme cardiaque graves et porteurs de pacemaker/défibrillateur',
    labelAr: 'اضطرابات نظم القلب الخطيرة وحاملي المنظم القلبي',
    category: 'Cardiologie',
    synonyms: ['trouble du rythme', 'pacemaker', 'défibrillateur', 'BAV complet', 'fibrillation'],
    payload: { aldNumber: 7, cnasCoverage: 100, icd10: 'I49' }
  },
  {
    code: 'ALD-08',
    labelFr: 'Valvulopathies cardiaques évoluées et prothèses valvulaires',
    labelAr: 'اعتلال صمامات القلب المتقدم والصمامات الاصطناعية',
    category: 'Cardiologie',
    synonyms: ['valvulopathie', 'rétrécissement mitral', 'RAA', 'prothèse valvulaire', 'fuite aortique'],
    payload: { aldNumber: 8, cnasCoverage: 100, icd10: 'I35' }
  },
  {
    code: 'ALD-09',
    labelFr: 'Déficits immunitaires primitifs et secondaires graves (VIH / SIDA)',
    labelAr: 'نقص المناعة الأولي والثانوي الحاد (فيروس السيدا)',
    category: 'Immunologie / Infectiologie',
    synonyms: ['déficit immunitaire', 'VIH', 'SIDA', 'immunodépression'],
    payload: { aldNumber: 9, cnasCoverage: 100, icd10: 'B24' }
  },
  {
    code: 'ALD-10',
    labelFr: 'Diabète de type 1 et type 2 avec complications évolutives',
    labelAr: 'داء السكري من النوع الأول والثاني مع مضاعفات',
    category: 'Endocrinologie / Métabolisme',
    synonyms: ['diabète', 'DID', 'DNID', 'insuline', 'glycémie', 'néphropathie diabétique', 'pied diabétique'],
    payload: { aldNumber: 10, cnasCoverage: 100, icd10: 'E10-E14' }
  },
  {
    code: 'ALD-11',
    labelFr: 'Formes sévères des affections neurologiques et musculaires (SLA, Myopathies)',
    labelAr: 'الأمراض العصبية والعضلية الشديدة (الضمور العضلي)',
    category: 'Neurologie',
    synonyms: ['myopathie', 'dystrophie musculaire', 'SLA', 'Charcot', 'maladie motoneurone'],
    payload: { aldNumber: 11, cnasCoverage: 100, icd10: 'G71' }
  },
  {
    code: 'ALD-12',
    labelFr: 'Hémoglobinopathies graves (Thalassémie majeure, Drépanocytose homozygote)',
    labelAr: 'اعتلالات الهيموغلوبين الخطيرة (الثلاسيميا الكبرى وفقر الدم المنجلي)',
    category: 'Hématologie',
    synonyms: ['thalassémie', 'drépanocytose', 'anémie hémolytique', 'hémoglobinopathie'],
    payload: { aldNumber: 12, cnasCoverage: 100, icd10: 'D56-D57' }
  },
  {
    code: 'ALD-13',
    labelFr: 'Hémophilie et affections constitutionnelles de l’hémostase',
    labelAr: 'مرض الناعور (الهيموفيليا) وأمراض تخثر الدم الوراثية',
    category: 'Hématologie',
    synonyms: ['hémophilie', 'Willebrand', 'déficit facteur VIII', 'déficit facteur IX', 'coagulation'],
    payload: { aldNumber: 13, cnasCoverage: 100, icd10: 'D66-D68' }
  },
  {
    code: 'ALD-14',
    labelFr: 'Hypertension artérielle sévère et compliquée (HTA maligne avec retentissement viscéral)',
    labelAr: 'ارتفاع ضغط الدم الشديد والمصحوب بمضاعفات حشوية',
    category: 'Cardiologie',
    synonyms: ['HTA sévère', 'HTA maligne', 'hypertension compliquée', 'retentissement viscéral'],
    payload: { aldNumber: 14, cnasCoverage: 100, icd10: 'I15' }
  },
  {
    code: 'ALD-15',
    labelFr: 'Lèpre (Maladie de Hansen)',
    labelAr: 'مرض الجذام',
    category: 'Maladies Infectieuses',
    synonyms: ['lèpre', 'hansen', 'mycobacterium leprae'],
    payload: { aldNumber: 15, cnasCoverage: 100, icd10: 'A30' }
  },
  {
    code: 'ALD-16',
    labelFr: 'Maladie de Parkinson et syndromes parkinsoniens',
    labelAr: 'مرض باركنسون (الشلل الرعاش)',
    category: 'Neurologie',
    synonyms: ['parkinson', 'tremblement de repos', 'akinésie', 'rigidité extrapyramidale'],
    payload: { aldNumber: 16, cnasCoverage: 100, icd10: 'G20' }
  },
  {
    code: 'ALD-17',
    labelFr: 'Maladies métaboliques héréditaires (Phénylcétonurie, Glycogénoses)',
    labelAr: 'الأمراض الاستقلابية الوراثية',
    category: 'Pédiatrie / Génétique',
    synonyms: ['métabolisme héréditaire', 'phénylcétonurie', 'glycogénose', 'maladie lysosomale'],
    payload: { aldNumber: 17, cnasCoverage: 100, icd10: 'E70-E88' }
  },
  {
    code: 'ALD-18',
    labelFr: 'Mucoviscidose (Fibrose kystique)',
    labelAr: 'التليف الكيسي (داء ليفية الكيسية)',
    category: 'Pneumologie / Pédiatrie',
    synonyms: ['mucoviscidose', 'fibrose kystique', 'gêne respiratoire chronique'],
    payload: { aldNumber: 18, cnasCoverage: 100, icd10: 'E84' }
  },
  {
    code: 'ALD-19',
    labelFr: 'Insuffisance rénale chronique terminale (IRCT sous dialyse ou greffe)',
    labelAr: 'القصور الكلوي المزمن النهائي (غسيل الكلى أو زراعة الكلى)',
    category: 'Néphrologie',
    synonyms: ['insuffisance rénale', 'hémodialyse', 'dialyse', 'IRCT', 'greffe rénale'],
    payload: { aldNumber: 19, cnasCoverage: 100, icd10: 'N18.5' }
  },
  {
    code: 'ALD-20',
    labelFr: 'Insuffisance respiratoire chronique grave (BPCO oxygénodépendante, Asthme sévère)',
    labelAr: 'القصور التنفسي المزمن الشديد (الانسداد الرئوي والربو الحاد)',
    category: 'Pneumologie',
    synonyms: ['BPCO', 'insuffisance respiratoire', 'oxygénothérapie', 'asthme sévère', 'emphysème'],
    payload: { aldNumber: 20, cnasCoverage: 100, icd10: 'J96.1' }
  },
  {
    code: 'ALD-21',
    labelFr: 'Poliomyélite antérieure aiguë et ses séquelles',
    labelAr: 'شلل الأطفال الحاد ومضاعفاته',
    category: 'Neurologie',
    synonyms: ['poliomyélite', 'paralysie flasque', 'séquelles polio'],
    payload: { aldNumber: 21, cnasCoverage: 100, icd10: 'B91' }
  },
  {
    code: 'ALD-22',
    labelFr: 'Affections psychiatriques de longue durée (Schizophrénie, Trouble bipolaire, Dépression sévère)',
    labelAr: 'الأمراض النفسية والعقلية المزمنة (الفصام، ثنائي القطب، الاكتئاب الحاد)',
    category: 'Psychiatrie',
    synonyms: ['schizophrénie', 'trouble bipolaire', 'dépression récurrente', 'psychose'],
    payload: { aldNumber: 22, cnasCoverage: 100, icd10: 'F20-F31' }
  },
  {
    code: 'ALD-23',
    labelFr: 'Rectocolite hémorragique (RCH) et Maladie de Crohn évolutives',
    labelAr: 'التهاب القولون التقرحي وداء كرون النشط',
    category: 'Gastro-Entérologie',
    synonyms: ['MICI', 'Crohn', 'RCH', 'rectocolite', 'colite inflammatoire'],
    payload: { aldNumber: 23, cnasCoverage: 100, icd10: 'K50-K51' }
  },
  {
    code: 'ALD-24',
    labelFr: 'Rhumatismes inflammatoires chroniques (Polyarthrite rhumatoïde, Spondylarthrite)',
    labelAr: 'الروماتيزم الالتهابي المزمن (التهاب المفاصل الروماتويدي والتهاب الفقار)',
    category: 'Rhumatologie',
    synonyms: ['polyarthrite', 'PR', 'spondylarthrite', 'SPA', 'arthrite chronique'],
    payload: { aldNumber: 24, cnasCoverage: 100, icd10: 'M05-M45' }
  },
  {
    code: 'ALD-25',
    labelFr: 'Sclérose en plaques (SEP) et encéphalomyélites',
    labelAr: 'التصلب اللويحي المتعدد (التصلب العصبي)',
    category: 'Neurologie',
    synonyms: ['SEP', 'sclérose en plaques', 'poussée neurologique', 'démyélinisation'],
    payload: { aldNumber: 25, cnasCoverage: 100, icd10: 'G35' }
  },
  {
    code: 'ALD-26',
    labelFr: 'Tumeurs malignes et affections malignes du tissu lymphatique ou hématopoïétique (Cancers)',
    labelAr: 'الأورام الخبيثة والسرطانات وأمراض الدم الخبيثة',
    category: 'Oncologie / Hématologie',
    synonyms: ['cancer', 'tumeur maligne', 'chimiothérapie', 'leucémie', 'lymphome', 'radiothérapie'],
    payload: { aldNumber: 26, cnasCoverage: 100, icd10: 'C00-C97' }
  }
];

// ══════════════════════════════════════════════════════════════════════════════
// 2. ÉTENDUE DE DIAGNOSTICS CIM-10 / INSP ALGÉRIE (Cancers, Spécialités & Pathologies)
// ══════════════════════════════════════════════════════════════════════════════
const COMPREHENSIVE_DIAGNOSES = [
  // ONCOLOGIE (Registre National des Cancers - INSP)
  { code: 'C50.9', labelFr: 'Cancer du sein (Tumeur maligne du sein)', labelAr: 'سرطان الثدي', category: 'Oncologie', synonyms: ['cancer du sein', 'néoplasie mammaire', 'adénocarcinome mammaire'] },
  { code: 'C34.9', labelFr: 'Cancer bronchopulmonaire (Cancer du poumon)', labelAr: 'سرطان الرئة والقصبات الهوائية', category: 'Oncologie', synonyms: ['cancer poumon', 'cancer bronchique', 'carcinome pulmonaire'] },
  { code: 'C18.9', labelFr: 'Cancer du côlon (Cancer colorectal)', labelAr: 'سرطان القولون', category: 'Oncologie', synonyms: ['cancer côlon', 'adénocarcinome colique', 'polype dégénéré'] },
  { code: 'C20', labelFr: 'Cancer du rectum', labelAr: 'سرطان المستقيم', category: 'Oncologie', synonyms: ['cancer rectum', 'tumeur rectale'] },
  { code: 'C61', labelFr: 'Cancer de la prostate', labelAr: 'سرطان البروستات', category: 'Oncologie', synonyms: ['cancer prostate', 'adénocarcinome prostatique', 'PSA élevé'] },
  { code: 'C16.9', labelFr: 'Cancer de l’estomac', labelAr: 'سرطان المعدة', category: 'Oncologie', synonyms: ['cancer estomac', 'adénocarcinome gastrique'] },
  { code: 'C22.0', labelFr: 'Carcinome hépatocellulaire (Cancer du foie)', labelAr: 'سرطان الكبد الأولي', category: 'Oncologie', synonyms: ['cancer foie', 'carcinome hépatocellulaire', 'CHC'] },
  { code: 'C53.9', labelFr: 'Cancer du col de l’utérus', labelAr: 'سرطان عنق الرحم', category: 'Oncologie', synonyms: ['cancer col utérin', 'HPV', 'dysplasie cervicale'] },
  { code: 'C73', labelFr: 'Cancer de la glande thyroïde', labelAr: 'سرطان الغدة الدرقية', category: 'Oncologie', synonyms: ['cancer thyroïde', 'nodule thyroïdien suspect', 'carcinome papillaire'] },
  { code: 'C81.9', labelFr: 'Lymphome de Hodgkin', labelAr: 'لمفومة هودجكين', category: 'Oncologie', synonyms: ['maladie de Hodgkin', 'lymphome hodgkinien'] },
  { code: 'C85.9', labelFr: 'Lymphome non hodgkinien (LNH)', labelAr: 'لمفومة لاهودجكينية', category: 'Oncologie', synonyms: ['LNH', 'lymphome b', 'lymphome diffus'] },
  { code: 'C92.0', labelFr: 'Leucémie myéloïde aiguë (LMA)', labelAr: 'ابيضاض الدم النقوي الحاد', category: 'Hématologie / Oncologie', synonyms: ['LMA', 'leucémie aiguë'] },
  { code: 'C91.0', labelFr: 'Leucémie lymphoblastique aiguë (LAL)', labelAr: 'ابيضاض الدم اللمفاوي الحاد', category: 'Hématologie / Oncologie', synonyms: ['LAL', 'leucémie pédiatrique'] },
  { code: 'C90.0', labelFr: 'Myélome multiple (Maladie de Kahler)', labelAr: 'الورم النقوي المتعدد', category: 'Hématologie / Oncologie', synonyms: ['myélome', 'Kahler', 'pic monoclonal', 'plasmocytome'] },
  { code: 'C67.9', labelFr: 'Cancer de la vessie', labelAr: 'سرطان المثانة', category: 'Oncologie', synonyms: ['cancer vessie', 'carcinome urothélial', 'hématurie néoplasique'] },

  // CARDIOLOGIE & VASCULAIRE
  { code: 'I20.0', labelFr: 'Angor instable (Syndrome coronarien sans sus-décalage de ST)', labelAr: 'الذبحة الصدرية غير المستقرة', category: 'Cardiologie', synonyms: ['angor instable', 'SCA', 'douleur précordiale'] },
  { code: 'I25.1', labelFr: 'Cardiopathie ischémique athéroscléreuse', labelAr: 'مرض القلب الإقفاري التصلبي', category: 'Cardiologie', synonyms: ['ischémie myocardique chronique', 'coronaropathie stable'] },
  { code: 'I05.0', labelFr: 'Rétrécissement mitral rhumatismal (Séquelle de RAA)', labelAr: 'تضيق الصمام التاجي الروماتيزمي', category: 'Cardiologie', synonyms: ['RM', 'RAA cardiaque', 'rhumatisme articulaire aigu'] },
  { code: 'I26.9', labelFr: 'Embolie pulmonaire', labelAr: 'الانصمام الرئوي', category: 'Cardiologie / Pneumologie', synonyms: ['embolie pulmonaire', 'EP', 'douleur basi-thoracique'] },
  { code: 'I42.0', labelFr: 'Cardiomyopathie dilatée', labelAr: 'اعتلال عضلة القلب التوسعي', category: 'Cardiologie', synonyms: ['CMD', 'cardiopathie dilatée'] },
  { code: 'I47.1', labelFr: 'Tachycardie supraventriculaire (Bouveret)', labelAr: 'تسارع ضربات القلب فوق البطيني', category: 'Cardiologie', synonyms: ['maladie de Bouveret', 'TSV', 'tachycardie jonctionnelle'] },
  { code: 'I71.4', labelFr: 'Anévrisme de l’aorte abdominale', labelAr: 'تمدد الأوعية الدموية في الشريان الأبهر البطني', category: 'Cardiologie / Vasculaire', synonyms: ['AAA', 'anévrisme aorte'] },

  // GASTRO-ENTÉROLOGIE & HÉPATOLOGIE
  { code: 'K25.9', labelFr: 'Ulcère gastrique', labelAr: 'قرحة المعدة', category: 'Gastro-Entérologie', synonyms: ['ulcère gastrique', 'UGD', 'épigastralgie', 'Helicobacter pylori'] },
  { code: 'K26.9', labelFr: 'Ulcère duodénal', labelAr: 'قرحة الاثني عشر', category: 'Gastro-Entérologie', synonyms: ['ulcère duodénal', 'douleur post-prandiale'] },
  { code: 'K21.0', labelFr: 'Reflux gastro-œsophagien avec œsophagite', labelAr: 'ارتجاع المريء مع التهاب', category: 'Gastro-Entérologie', synonyms: ['RGO', 'brûlure rétro-sternale', 'pyrosis'] },
  { code: 'K70.3', labelFr: 'Cirrhose hépatique (alcoolique, virale ou métabolique)', labelAr: 'تليف الكبد', category: 'Hépatologie', synonyms: ['cirrhose', 'hypertension portale', 'ascite'] },
  { code: 'K80.2', labelFr: 'Lithiase biliaire (Calculs de la vésicule sans cholécystite)', labelAr: 'حصى المرارة', category: 'Gastro-Entérologie', synonyms: ['lithiase vésiculaire', 'calcul vésicule', 'colique hépatique'] },
  { code: 'K81.0', labelFr: 'Cholécystite aiguë', labelAr: 'التهاب المرارة الحاد', category: 'Gastro-Entérologie', synonyms: ['cholécystite', 'vésicule infectée', 'signe de Murphy'] },
  { code: 'K85.9', labelFr: 'Pancréatite aiguë', labelAr: 'التهاب البنكرياس الحاد', category: 'Gastro-Entérologie', synonyms: ['pancréatite aiguë', 'lipasémie élevée', 'douleur transfixiante'] },
  { code: 'K58.0', labelFr: 'Syndrome du côlon irritable avec diarrhée/constipation (Colopathie)', labelAr: 'متلازمة القولون العصبي', category: 'Gastro-Entérologie', synonyms: ['colopathie fonctionnelle', 'côlon irritable', 'ballonnements'] },
  { code: 'K90.0', labelFr: 'Maladie cœliaque (Intolérance au gluten)', labelAr: 'الداء البطني (حساسية الغلوتين)', category: 'Gastro-Entérologie', synonyms: ['maladie cœliaque', 'intolérance gluten', 'diarrhée chronique'] },

  // ENDOCRINOLOGIE & MÉTABOLISME
  { code: 'E06.3', labelFr: 'Thyroïdite auto-immune (Maladie de Hashimoto)', labelAr: 'التهاب الغدة الدرقية المناعي (هاشيموتو)', category: 'Endocrinologie', synonyms: ['Hashimoto', 'thyroïdite auto-immune', 'anticorps anti-TPO'] },
  { code: 'E27.1', labelFr: 'Insuffisance surrénalienne primaire (Maladie d’Addison)', labelAr: 'قصور الكظر الأولي (مرض أديسون)', category: 'Endocrinologie', synonyms: ['Addison', 'mélanodermie', 'déficit cortisol'] },
  { code: 'E24.9', labelFr: 'Syndrome de Cushing', labelAr: 'متلازمة كوشينغ', category: 'Endocrinologie', synonyms: ['Cushing', 'hypercorticisme', 'faciès lunaire'] },
  { code: 'E28.2', labelFr: 'Syndrome des ovaires polykystiques (SOPK)', labelAr: 'متلازمة تكيس المبايض', category: 'Endocrinologie / Gynécologie', synonyms: ['SOPK', 'ovaires polykystiques', 'hyperandrogénie'] },
  { code: 'E83.5', labelFr: 'Troubles du métabolisme du calcium (Hypercalcémie / Hypocalcémie)', labelAr: 'اضطرابات استقلاب الكالسيوم', category: 'Endocrinologie', synonyms: ['hypocalcémie', 'hypercalcémie', 'parathyroïde'] },

  // NÉPHROLOGIE & UROLOGIE
  { code: 'N20.0', labelFr: 'Calcul du rein (Lithiase rénale)', labelAr: 'حصى الكلى', category: 'Néphrologie / Urologie', synonyms: ['calcul rénal', 'lithiase urinaire', 'colique néphrétique'] },
  { code: 'N10', labelFr: 'Pyélonéphrite aiguë', labelAr: 'التهاب الحويضة والكلية الحاد', category: 'Néphrologie / Infectiologie', synonyms: ['PNA', 'infection rénale haute', 'douleur lombaire fébrile'] },
  { code: 'N30.0', labelFr: 'Cystite aiguë non compliquée', labelAr: 'التهاب المثانة الحاد', category: 'Urologie / Infectiologie', synonyms: ['cystite', 'infection urinaire basse', 'pollakiurie', 'brûlures mictionnelles'] },
  { code: 'N40', labelFr: 'Hypertrophie bénigne de la prostate (HBP)', labelAr: 'تضخم البروستات الحميد', category: 'Urologie', synonyms: ['HBP', 'adénome prostatique', 'dysurie'] },
  { code: 'N04.9', labelFr: 'Syndrome néphrotique', labelAr: 'المتنازمة الكلوية', category: 'Néphrologie', synonyms: ['syndrome néphrotique', 'protéinurie massive', 'œdèmes'] },

  // NEUROLOGIE & PSYCHIATRIE
  { code: 'G40.9', labelFr: 'Épilepsie sans précision (Crises comitiales)', labelAr: 'مرض الصرع', category: 'Neurologie', synonyms: ['épilepsie', 'convulsions', 'crise tonico-clonique'] },
  { code: 'G43.9', labelFr: 'Migraine sans aura / avec aura', labelAr: 'الصداع النصفي (الشقيقة)', category: 'Neurologie', synonyms: ['migraine', 'céphalée pulsatile', 'hémicrânie'] },
  { code: 'G56.0', labelFr: 'Syndrome du canal carpien', labelAr: 'متلازمة النفق الرسغي', category: 'Neurologie', synonyms: ['canal carpien', 'paresthésies mains', 'engourdissement doigts'] },
  { code: 'G50.0', labelFr: 'Névralgie du trijumeau', labelAr: 'ألم العصب ثلاثي التوائم', category: 'Neurologie', synonyms: ['névralgie faciale', 'douleur fulgurante visage'] },
  { code: 'F41.1', labelFr: 'Trouble anxiété généralisée (TAG)', labelAr: 'اضطراب القلق العام', category: 'Psychiatrie', synonyms: ['anxiété', 'angoisse', 'stress chronique'] },
  { code: 'F41.0', labelFr: 'Trouble panique (Attaques de panique)', labelAr: 'اضطراب الهلع (نوبات الذعر)', category: 'Psychiatrie', synonyms: ['crise d’angoisse aiguë', 'attaque de panique'] },
  { code: 'F32.9', labelFr: 'Épisode dépressif majeur', labelAr: 'نوبة الاكتئاب الحاد', category: 'Psychiatrie', synonyms: ['dépression', 'mélancolie', 'tristesse de l’humeur'] },
  { code: 'F51.0', labelFr: 'Insomnie non organique', labelAr: 'الأرق المزمن', category: 'Psychiatrie', synonyms: ['insomnie', 'trouble du sommeil'] },

  // RHUMATOLOGIE & APPAREIL LOCOMOTEUR
  { code: 'M17.9', labelFr: 'Gonarthrose (Arthrose du genou)', labelAr: 'فصال الركبة (خشونة الركبة)', category: 'Rhumatologie', synonyms: ['gonarthrose', 'arthrose genou', 'gonalgie mécanique'] },
  { code: 'M16.9', labelFr: 'Coxarthrose (Arthrose de la hanche)', labelAr: 'فصال الورك', category: 'Rhumatologie', synonyms: ['coxarthrose', 'arthrose hanche'] },
  { code: 'M54.5', labelFr: 'Lombalgie commune (Lumbago, mal de dos)', labelAr: 'ألم أسفل الظهر (عرق الرعشة / لوكباغو)', category: 'Rhumatologie', synonyms: ['lumbago', 'lombalgie aiguë', 'tour de reins'] },
  { code: 'M54.3', labelFr: 'Sciatique (Névralgie sciatique)', labelAr: 'عرق النسا (ألم العصب الوركي)', category: 'Rhumatologie', synonyms: ['sciatique', 'lombosciatique', 'hernie discale L5-S1'] },
  { code: 'M54.2', labelFr: 'Cervicalgie et névralgie cervico-brachiale (NCB)', labelAr: 'ألم الرقبة والعنق', category: 'Rhumatologie', synonyms: ['cervicalgie', 'NCB', 'torticolis'] },
  { code: 'M81.9', labelFr: 'Ostéoporose post-ménopausique ou sénile', labelAr: 'هشاشة العظام', category: 'Rhumatologie', synonyms: ['ostéoporose', 'déminéralisation osseuse', 'fracture tassement'] },
  { code: 'M75.1', labelFr: 'Tendinopathie de la coiffe des rotateurs (Épaule douloureuse)', labelAr: 'التهاب أوتار الكتف', category: 'Rhumatologie', synonyms: ['tendinite épaule', 'périarthrite scapulohumérale'] },

  // PNEUMOLOGIE & INFECTIOLOGIE
  { code: 'A15.0', labelFr: 'Tuberculose pulmonaire (BK positif)', labelAr: 'السل الرئوي (داء الدرن)', category: 'Pneumologie / Infectiologie', synonyms: ['tuberculose', 'BK', 'crachats hémoptoïques', 'toux fébrile'] },
  { code: 'B18.2', labelFr: 'Hépatite virale C chronique', labelAr: 'التهاب الكبد الفيروسي ج المزمن', category: 'Hépatologie / Infectiologie', synonyms: ['hépatite C', 'VHC', 'PCR VHC'] },
  { code: 'B18.1', labelFr: 'Hépatite virale B chronique', labelAr: 'التهاب الكبد الفيروسي ب المزمن', category: 'Hépatologie / Infectiologie', synonyms: ['hépatite B', 'VHB', 'Ag HBs'] },
  { code: 'B02.9', labelFr: 'Zona sans complication', labelAr: 'الحزام الناري (داء المنطقة)', category: 'Dermatologie / Infectiologie', synonyms: ['zona', 'herpès zoster', 'éruption métamérique'] },
  { code: 'B01.9', labelFr: 'Varicelle sans complication', labelAr: 'جدري الماء (بوشوكة)', category: 'Pédiatrie / Infectiologie', synonyms: ['varicelle', 'bouchouka', 'prurit vésiculeux'] },
  { code: 'A09', labelFr: 'Gastro-entérite aiguë infectieuse (Diarrhée et gastroentérite)', labelAr: 'التهاب المعدة والأمعاء الحاد', category: 'Gastro-Entérologie / Infectiologie', synonyms: ['gastro', 'diarrhée aiguë', 'vomissements fébriles'] }
];

// ══════════════════════════════════════════════════════════════════════════════
// 3. ACTES RADIOLOGIQUES & IMAGERIE COMPLÈTE (NGAP Algérie)
// ══════════════════════════════════════════════════════════════════════════════
const COMPREHENSIVE_RADIOLOGY = [
  {
    code: 'RAD_THORAX',
    labelFr: 'Radiographie du thorax face (Téléthorax)',
    labelAr: 'أشعة الصدر بالأشعة السينية',
    category: 'Radiologie conventionnelle',
    synonyms: ['radio thorax', 'téléthorax', 'cliché pulmonaire'],
    payload: { modality: 'CR', contrast: false, organs: ['Poumons', 'Médiastin', 'Cœur'] }
  },
  {
    code: 'RAD_ASP',
    labelFr: 'Abdomen sans préparation (ASP debout et couché)',
    labelAr: 'أشعة البطن بدون تحضير',
    category: 'Radiologie conventionnelle',
    synonyms: ['ASP', 'abdomen aigu', 'niveaux hydro-aériques', 'lithiase radio-opaque'],
    payload: { modality: 'CR', contrast: false, organs: ['Abdomen'] }
  },
  {
    code: 'RAD_RACHIS_LOMB',
    labelFr: 'Radiographie du rachis lombaire face + profil',
    labelAr: 'أشعة الفقرات القطنية وأسفل الظهر',
    category: 'Radiologie conventionnelle',
    synonyms: ['radio lombaire', 'rachis lombo-sacré', 'lumbago'],
    payload: { modality: 'CR', contrast: false, organs: ['Rachis lombaire'] }
  },
  {
    code: 'RAD_RACHIS_CERV',
    labelFr: 'Radiographie du rachis cervical face + profil',
    labelAr: 'أشعة الفقرات العنقية',
    category: 'Radiologie conventionnelle',
    synonyms: ['radio cervicale', 'rachis cervical'],
    payload: { modality: 'CR', contrast: false, organs: ['Rachis cervical'] }
  },
  {
    code: 'RAD_BASSIN',
    labelFr: 'Radiographie du bassin de face',
    labelAr: 'أشعة الحوض',
    category: 'Radiologie conventionnelle',
    synonyms: ['radio bassin', 'hanches', 'articulations sacro-iliaques'],
    payload: { modality: 'CR', contrast: false, organs: ['Bassin', 'Hanches'] }
  },
  {
    code: 'RAD_GENOU',
    labelFr: 'Radiographie du genou face + profil en charge',
    labelAr: 'أشعة مفصل الركبة',
    category: 'Radiologie conventionnelle',
    synonyms: ['radio genou', 'gonarthrose', 'ménisque', 'trauma genou'],
    payload: { modality: 'CR', contrast: false, organs: ['Genou'] }
  },
  {
    code: 'ECHO_ABDO_PELV',
    labelFr: 'Échographie abdomino-pelvienne complète',
    labelAr: 'فحص بالموجات فوق الصوتية للبطن والحوض',
    category: 'Échographie',
    synonyms: ['écho abdo', 'échographie abdominale', 'vésicule', 'foie', 'reins', 'rate', 'vessie'],
    payload: { modality: 'US', preparation: 'À jeun strict 6 heures et vessie pleine' }
  },
  {
    code: 'ECHO_THYROIDE',
    labelFr: 'Échographie thyroïdienne et cervicale (ganglions)',
    labelAr: 'فحص الغدة الدرقية بالموجات فوق الصوتية',
    category: 'Échographie',
    synonyms: ['écho thyroïde', 'nodule thyroïdien', 'goitre'],
    payload: { modality: 'US', preparation: 'Aucune préparation' }
  },
  {
    code: 'ECHO_MAMMAIRE',
    labelFr: 'Échographie mammaire bilatérale et aires ganglionnaires',
    labelAr: 'فحص الثدي بالموجات فوق الصوتية',
    category: 'Échographie',
    synonyms: ['écho mammaire', 'nodule sein', 'kyste mammaire'],
    payload: { modality: 'US', preparation: 'Amener mammographie si disponible' }
  },
  {
    code: 'ECHO_DOPPLER_MI',
    labelFr: 'Écho-Doppler veineux des membres inférieurs (Recherche de TVP)',
    labelAr: 'دوبلر الأوردة للأطراف السفلية',
    category: 'Doppler vasculaire',
    synonyms: ['doppler veineux', 'phlébite', 'thrombose', 'varices'],
    payload: { modality: 'US-Doppler', preparation: 'Aucune' }
  },
  {
    code: 'ECHO_DOPPLER_TSA',
    labelFr: 'Écho-Doppler des troncs supra-aortiques (Artères carotides et vertébrales)',
    labelAr: 'دوبلر الشرايين السباتية فوق الأبهرية',
    category: 'Doppler vasculaire',
    synonyms: ['doppler carotides', 'TSA', 'sténose carotidienne', 'bilan AVC'],
    payload: { modality: 'US-Doppler', preparation: 'Aucune' }
  },
  {
    code: 'ECHO_COEUR_ETT',
    labelFr: 'Échocardiographie-Doppler transthoracique (ETT)',
    labelAr: 'مخطط صدى القلب عبر الصدر',
    category: 'Cardiologie / Imagerie',
    synonyms: ['ETT', 'écho cœur', 'fraction d’éjection', 'valves cardiaques'],
    payload: { modality: 'US-Cardio', preparation: 'Aucune' }
  },
  {
    code: 'MAMMO_BILAT',
    labelFr: 'Mammographie bilatérale numérique (Dépistage et diagnostic)',
    labelAr: 'تصوير الثدي الشعاعي الرقمي',
    category: 'Sénologie',
    synonyms: ['mammographie', 'mammo', 'ACR', 'dépistage cancer du sein'],
    payload: { modality: 'MG', preparation: '1ère partie de cycle de préférence' }
  },
  {
    code: 'TDM_CEREBRAL',
    labelFr: 'Scanner cérébral sans et avec injection de produit de contraste',
    labelAr: 'الأشعة المقطعية للدماغ (سكانير المخ)',
    category: 'Tomodensitométrie (Scanner)',
    synonyms: ['scanner cérébral', 'TDM cerveau', 'bilan céphalées', 'suspicion AVC'],
    payload: { modality: 'CT', contrast: true, preparation: 'Créatininémie récente requise' }
  },
  {
    code: 'TDM_THORAX',
    labelFr: 'Scanner thoracique haute résolution (TDM Thoracique)',
    labelAr: 'الأشعة المقطعية للصدر (سكانير الصدر)',
    category: 'Tomodensitométrie (Scanner)',
    synonyms: ['scanner thoracique', 'TDM thorax', 'nodule pulmonaire', 'DDB', 'BPCO'],
    payload: { modality: 'CT', contrast: true }
  },
  {
    code: 'TDM_ABDO_PELV',
    labelFr: 'Scanner abdomino-pelvien avec injection de contraste',
    labelAr: 'الأشعة المقطعية للبطن والحوض (سكانير البطن)',
    category: 'Tomodensitométrie (Scanner)',
    synonyms: ['scanner abdo', 'TDM abdomino-pelvienne', 'bilan d’extension'],
    payload: { modality: 'CT', contrast: true, preparation: 'À jeun 4h, créatinine récente' }
  },
  {
    code: 'IRM_CEREBRALE',
    labelFr: 'IRM cérébrale avec séquences de diffusion, FLAIR et T1 injecté',
    labelAr: 'التصوير بالرنين المغناطيسي للدماغ (IRM المخ)',
    category: 'Imagerie par Résonance Magnétique',
    synonyms: ['IRM cérébrale', 'neuro-IRM', 'sclérose en plaques', 'tumeur cérébrale'],
    payload: { modality: 'MRI', contrast: true, contraindications: ['Pacemaker', 'Corps étrangers métalliques'] }
  },
  {
    code: 'IRM_GENOU',
    labelFr: 'IRM du genou (Exploration méniscale, ligamentaire et cartilagineuse)',
    labelAr: 'الرنين المغناطيسي لمفصل الركبة',
    category: 'Imagerie par Résonance Magnétique',
    synonyms: ['IRM genou', 'ligament croisé', 'lésion méniscale'],
    payload: { modality: 'MRI', contrast: false }
  },
  {
    code: 'IRM_RACHIS_LOMB',
    labelFr: 'IRM du rachis lombaire (Recherche de hernie discale / canal étroit)',
    labelAr: 'الرنين المغناطيسي للفقرات القطنية',
    category: 'Imagerie par Résonance Magnétique',
    synonyms: ['IRM lombaire', 'hernie discale', 'conflit disco-radiculaire', 'sciatique'],
    payload: { modality: 'MRI', contrast: false }
  },
  {
    code: 'PANORAMIQUE_DENT',
    labelFr: 'Orthopantomogramme (Panoramique dentaire)',
    labelAr: 'الأشعة البانورامية للأسنان والفكين',
    category: 'Radiologie dentaire',
    synonyms: ['radio panoramique', 'dents de sagesse', 'maxillaire'],
    payload: { modality: 'PX', contrast: false }
  },
  {
    code: 'OSTEODENSITO',
    labelFr: 'Ostéodensitométrie biphotonique lombaire et fémorale (DEXA)',
    labelAr: 'قياس كثافة المعادن في العظام',
    category: 'Densitométrie osseuse',
    synonyms: ['DEXA', 'ostéodensitométrie', 'T-score', 'bilan ostéoporose'],
    payload: { modality: 'DXA', contrast: false }
  }
];

// ══════════════════════════════════════════════════════════════════════════════
// 4. BILANS BIOLOGIQUES COMPLETS (NABM Algérie)
// ══════════════════════════════════════════════════════════════════════════════
const COMPREHENSIVE_LAB_PANELS = [
  {
    code: 'FNS_COMPLET',
    labelFr: 'Formule et Numération Sanguine complète (FNS / NFS)',
    labelAr: 'تعداد الدم الكامل مع الصيغة اللمفاوية',
    category: 'Hématologie',
    synonyms: ['FNS', 'NFS', 'hémogramme', 'globules blancs', 'plaquettes', 'anémie'],
    payload: { fasting: false, specimen: 'Sang total EDTA' }
  },
  {
    code: 'VS_CRP',
    labelFr: 'Bilan inflammatoire (Vitesse de sédimentation VS + Protéine C-Réactive CRP)',
    labelAr: 'فحص مؤشرات الالتهاب (سرعة التثفل والبروتين التفاعلي)',
    category: 'Immunologie / Biochimie',
    synonyms: ['CRP', 'VS', 'vitesse de sédimentation', 'syndrome inflammatoire'],
    payload: { fasting: false, specimen: 'Sérum / Sang citraté' }
  },
  {
    code: 'BILAN_RENAL',
    labelFr: 'Bilan rénal complet (Urée, Créatininémie, DFG estimé CKD-EPI)',
    labelAr: 'وظائف الكلى الكاملة (اليوريا، الكرياتينين، تصفية الكلى)',
    category: 'Biochimie',
    synonyms: ['créatinine', 'urée', 'clairance', 'DFG', 'fonction rénale'],
    payload: { fasting: false, specimen: 'Sérum' }
  },
  {
    code: 'BILAN_HEPATIQUE',
    labelFr: 'Bilan hépatique complet (ASAT, ALAT, PAL, GGT, Bilirubine totale et directe)',
    labelAr: 'وظائف الكبد الكاملة (الإنزيمات الكبدية والبيليروبين)',
    category: 'Biochimie',
    synonyms: ['transaminases', 'ASAT', 'ALAT', 'GGT', 'phosphatases alcalines', 'foie'],
    payload: { fasting: true, specimen: 'Sérum' }
  },
  {
    code: 'BILAN_LIPIDIQUE',
    labelFr: 'Exploration d’une anomalie lipidique (EAL : Cholestérol total, HDL, LDL calculé, Triglycérides)',
    labelAr: 'فحص الدهون الكامل (الكولسترول، الشحوم الثلاثية، الكولسترول الجيد والضار)',
    category: 'Biochimie',
    synonyms: ['lipides', 'cholestérol', 'triglycérides', 'HDL', 'LDL', 'dyslipidémie'],
    payload: { fasting: true, specimen: 'Sérum (12h de jeûne)' }
  },
  {
    code: 'BILAN_GLYCEMIE',
    labelFr: 'Bilan glycémique complet (Glycémie à jeun + Hémoglobine glyquée HbA1c)',
    labelAr: 'فحص السكري الكامل (السكر الصائم والسكر التراكمي)',
    category: 'Biochimie',
    synonyms: ['sucre', 'glycémie', 'HbA1c', 'hémoglobine glyquée', 'diabète'],
    payload: { fasting: true, specimen: 'Fluorure + EDTA' }
  },
  {
    code: 'IONO_SANGUIN',
    labelFr: 'Ionogramme sanguin complet (Sodium Na+, Potassium K+, Chlore Cl-, Bicarbonates)',
    labelAr: 'مخطط شوارد الدم (الصوديوم والبوتاسيوم والكلور)',
    category: 'Biochimie',
    synonyms: ['ionogramme', 'sodium', 'potassium', 'chlore', 'troubles hydro-électrolytiques'],
    payload: { fasting: false, specimen: 'Sérum sans hémolyse' }
  },
  {
    code: 'BILAN_PHOSPHOCALCIQUE',
    labelFr: 'Bilan phosphocalcique (Calcémie totale, Albuminémie, Phosphorémie)',
    labelAr: 'فحص الكالسيوم والفوسفور في الدم',
    category: 'Biochimie',
    synonyms: ['calcémie', 'phosphore', 'calcium corrigé', 'vitamine d'],
    payload: { fasting: true, specimen: 'Sérum' }
  },
  {
    code: 'BILAN_MARTIAL',
    labelFr: 'Bilan martial complet (Fer sérique, Ferritinémie, Capacité totale de fixation / Transferrine)',
    labelAr: 'فحص مخزون الحديد في الدم',
    category: 'Biochimie / Hématologie',
    synonyms: ['ferritine', 'fer sérique', 'anémie ferriprive', 'coefficient de saturation'],
    payload: { fasting: true, specimen: 'Sérum le matin' }
  },
  {
    code: 'BILAN_HEMOSTASE',
    labelFr: 'Bilan d’hémostase et de coagulation (TP, Taux de Prothrombine, INR, TCA, Fibrinogène)',
    labelAr: 'فحص تخثر وسيولة الدم',
    category: 'Hématologie',
    synonyms: ['TP', 'INR', 'TCA', 'coagulation', 'Sintrom', 'anticoagulants'],
    payload: { fasting: false, specimen: 'Plasma citraté' }
  },
  {
    code: 'BILAN_THYROIDE',
    labelFr: 'Bilan thyroïdien de première intention (TSH ultra-sensible + T4 libre)',
    labelAr: 'فحص وظائف الغدة الدرقية (TSH و T4)',
    category: 'Endocrinologie / Biochimie',
    synonyms: ['TSH', 'T4L', 'thyroïde', 'hypothyroïdie', 'hyperthyroïdie'],
    payload: { fasting: false, specimen: 'Sérum' }
  },
  {
    code: 'PSA_TOTAL',
    labelFr: 'Antigène spécifique de la prostate (PSA total et PSA libre)',
    labelAr: 'المستضد النوعي للبروستات (PSA)',
    category: 'Marqueurs tumoraux',
    synonyms: ['PSA', 'prostate', 'dépistage cancer prostate'],
    payload: { fasting: false, specimen: 'Sérum (Éviter après toucher rectal ou vélo)' }
  },
  {
    code: 'ECBU',
    labelFr: 'Examen Cytobactériologique des Urines (ECBU avec antibiogramme)',
    labelAr: 'فحص البول الخلوي والبكتيري مع اختبار الحساسية للمضادات',
    category: 'Microbiologie',
    synonyms: ['ECBU', 'infection urinaire', 'germes', 'antibiogramme', 'leucocyturie'],
    payload: { fasting: false, specimen: 'Urine du matin (milieu de jet)' }
  },
  {
    code: 'SEROLOGIE_HEPATITES',
    labelFr: 'Sérologies des hépatites virales (Ag HBs, Ac anti-HBs, Ac anti-HBC, Sérologie VHC)',
    labelAr: 'التحاليل المصلية لالتهاب الكبد الفيروسي ب و ج',
    category: 'Sérologie / Virologie',
    synonyms: ['hépatite B', 'hépatite C', 'Ag HBs', 'sérologie virale'],
    payload: { fasting: false, specimen: 'Sérum' }
  },
  {
    code: 'SEROLOGIE_PRENATALE',
    labelFr: 'Bilan sérologique prénatal obligatoire (Toxoplasmose, Rubéole, TPHA-VDRL, Ag HBs)',
    labelAr: 'التحاليل المصلية الإلزامية قبل الزواج وأثناء الحمل',
    category: 'Sérologie',
    synonyms: ['toxo', 'rubéole', 'sérologie grossesse', 'visite prénuptiale'],
    payload: { fasting: false, specimen: 'Sérum' }
  }
];

// ══════════════════════════════════════════════════════════════════════════════
// 5. MODÈLES DE DOCUMENTS & LETTRES MÉDICALES OFFICIELLES
// ══════════════════════════════════════════════════════════════════════════════
const COMPREHENSIVE_LETTER_TEMPLATES = [
  {
    code: 'CERT_PRENUPTIAL',
    labelFr: 'Certificat médical prénuptial officiel (Visite obligatoire avant mariage)',
    labelAr: 'الشهادة الطبية الرسمية السابقة للزواج',
    category: 'Certificat légal',
    synonyms: ['mariage', 'prénuptial', 'certificat prénuptial', 'chifa'],
    payload: {
      category: 'prenuptial',
      body: `RÉPUBLIQUE ALGÉRIENNE DÉMOCRATIQUE ET POPULAIRE\nMINISTÈRE DE LA SANTÉ\n\nCERTIFICAT MÉDICAL PRÉNUPTIAL\n(Décret exécutif n° 06-154)\n\nJe soussigné, Docteur {{doctorName}}, certifie avoir examiné ce jour :\nM./Mme : {{patientName}}\nNé(e) le : {{patientDob}}\n\nEt avoir procédé à l'examen clinique complet ainsi qu'aux examens sérologiques et biologiques réglementaires.\n\nL'intéressé(e) a été informé(e) des résultats de ces examens et des conseils de prévention nécessaires.\n\nCertificat délivré en mains propres à l'intéressé(e) pour servir et valoir ce que de droit.`
    }
  },
  {
    code: 'CERT_EVACUATION_URG',
    labelFr: 'Lettre d’évacuation et transfert d’urgence (Vers UMC / SAMU)',
    labelAr: 'رسالة إجلاء ونقل استعجالي إلى مصلحة الاستعجالات',
    category: 'Urgence',
    synonyms: ['évacuation', 'transfert urgence', 'UMC', 'SAMU', 'détresse'],
    payload: {
      category: 'urgence',
      body: `URGENCES MÉDICALES - LETTRE DE TRANSFERT\n\nConfrère des Urgences Médico-Chirurgicales,\n\nJe vous adresse en urgence le/la patient(e) : {{patientName}}, âgé(e) de {{patientAge}} ans.\n\nMotif du transfert : {{motifUrgence}}\n\nConstantes vitales relevées au cabinet :\n- Pression artérielle : {{bloodPressure}} mmHg\n- Fréquence cardiaque : {{heartRate}} bpm\n- Saturation en O2 : {{spo2}} %\n- Glycémie capillaire : {{bloodSugar}} g/L\n\nPremiers gestes / Traitement d'urgence administré : {{emergencyTreatment}}\n\nMerci pour votre prise en charge spécialisée rapide.`
    }
  },
  {
    code: 'LETTRE_ORIENTATION_SPEC',
    labelFr: 'Lettre d’orientation et de liaison confraternelle (Avis spécialisé)',
    labelAr: 'رسالة توجيه واستشارة طبية متخصصة بين الزملاء',
    category: 'Orientation',
    synonyms: ['lettre confrère', 'avis spécialiste', 'orientation médicale', 'liaison'],
    payload: {
      category: 'orientation',
      body: `Cher(e) Confrère,\n\nJe vous adresse le/la patient(e) {{patientName}}, né(e) le {{patientDob}}, que je suis pour : {{mainDiagnosis}}.\n\nMotif de l'orientation :\n{{orientationReason}}\n\nObservations cliniques et résumé de l'histoire de la maladie :\n{{clinicalSummary}}\n\nExamens paracliniques déjà réalisés :\n{{previousExams}}\n\nTraitement habituel en cours :\n{{currentMedications}}\n\nJe sollicite votre avis diagnostique et votre proposition de prise en charge thérapeutique.\n\nEn vous remerciant de votre collaboration confraternelle.`
    }
  },
  {
    code: 'DEMANDE_ALD_CNAS',
    labelFr: 'Demande de protocole de soins et prise en charge à 100% (ALD Carte Chifa)',
    labelAr: 'طلب التكفل الطبي بنسبة 100% لمرض مزمن (بطاقة الشفاء)',
    category: 'Sécurité sociale',
    synonyms: ['ALD', 'chifa', '100%', 'CNAS', 'CASNOS', 'prise en charge'],
    payload: {
      category: 'cnas',
      body: `CAISSE NATIONALE DES ASSURANCES SOCIALES (CNAS / CASNOS)\nPROTOCOLE DE SOINS - AFFECTION DE LONGUE DURÉE (100% CHIFA)\n\nNom et Prénom du malade : {{patientName}}\nN° Sécurité Sociale : {{ssnNumber}}\nDate de naissance : {{patientDob}}\n\nAffection de Longue Durée motivant la demande :\n{{aldConditionName}}\n(Code ALD : {{aldCode}} / Code CIM-10 : {{icdCode}})\n\nArgumentaire diagnostique et thérapeutique :\n- Date de découverte : {{discoveryDate}}\n- Stade évolutif : {{clinicalStage}}\n- Traitement continu et surveillance nécessaires : {{plannedTreatment}}\n\nJe certifie que l'état de santé du patient justifie pleinement le bénéfice de l'exonération du ticket modérateur (100%).`
    }
  },
  {
    code: 'CERT_NON_CONTAGION',
    labelFr: 'Certificat de non-contagion scolaire et crèche',
    labelAr: 'شهادة عدم العدوى للمدارس ودور الحضانة',
    category: 'Certificat légal',
    synonyms: ['école', 'crèche', 'non contagion', 'reprise scolaire', 'varicelle'],
    payload: {
      category: 'certificat',
      body: `Je soussigné, Docteur {{doctorName}}, certifie avoir examiné ce jour l'enfant :\n{{patientName}}, né(e) le {{patientDob}}.\n\nJe certifie que son état de santé actuel ne présente aucun signe d'affection contagieuse ou évolutive.\n\nL'enfant peut fréquenter la crèche / l'établissement scolaire sans danger pour la collectivité.\n\nCertificat délivré pour servir et valoir ce que de droit.`
    }
  }
];

async function run() {
  console.log('🩺 ═══════════════════════════════════════════════════════════════════');
  console.log('🇩🇿 SEED COMPREHENSIVE ALGERIAN MEDICAL CATALOGS (CIM-10, ALD, NGAP)');
  console.log('🩺 ═══════════════════════════════════════════════════════════════════');

  const client = new Client(dbConfig);
  await client.connect();
  console.log(`🔌 Connected to database ${dbConfig.database} on ${dbConfig.host}:${dbConfig.port}`);

  const upsertQuery = `
    INSERT INTO medical_catalog (
      type, code, code_system, "labelFr", "labelAr", synonyms, payload, category, status, "isActive", search_text
    ) VALUES ($1, $2, $3, $4, $5, $6::jsonb, $7::jsonb, $8, $9, $10, $11)
    ON CONFLICT (type, code_system, code) WHERE "code" IS NOT NULL
    DO UPDATE SET
      "labelFr" = EXCLUDED."labelFr",
      "labelAr" = COALESCE(EXCLUDED."labelAr", medical_catalog."labelAr"),
      synonyms = EXCLUDED.synonyms,
      payload = EXCLUDED.payload,
      category = EXCLUDED.category,
      search_text = EXCLUDED.search_text,
      "updatedAt" = now()
    RETURNING (xmax = 0) AS is_insert;
  `;

  let totalInserted = 0;
  let totalUpdated = 0;

  try {
    await client.query('BEGIN');

    // 1. ALD CNAS
    console.log(`\n🎗️ Seeding ${ALD_CNAS_LIST.length} Official Algerian ALD conditions...`);
    for (const item of ALD_CNAS_LIST) {
      const searchText = [item.labelFr, ...(item.synonyms || []), item.code, item.labelAr].filter(Boolean).join(' ');
      const res = await client.query(upsertQuery, [
        'CHRONIC_CONDITION',
        item.code,
        'CNAS_ALD',
        item.labelFr,
        item.labelAr || null,
        JSON.stringify(item.synonyms || []),
        JSON.stringify(item.payload || {}),
        item.category || 'ALD CNAS',
        'ACTIVE',
        true,
        searchText,
      ]);
      if (res.rows[0]?.is_insert) totalInserted++; else totalUpdated++;
    }

    // 2. DIAGNOSES (CIM-10 & INSP)
    console.log(`🩺 Seeding ${COMPREHENSIVE_DIAGNOSES.length} Comprehensive CIM-10 / INSP diagnoses...`);
    for (const item of COMPREHENSIVE_DIAGNOSES) {
      const searchText = [item.labelFr, ...(item.synonyms || []), item.code, item.labelAr].filter(Boolean).join(' ');
      const res = await client.query(upsertQuery, [
        'DIAGNOSIS',
        item.code,
        'ICD10',
        item.labelFr,
        item.labelAr || null,
        JSON.stringify(item.synonyms || []),
        JSON.stringify({}),
        item.category || 'Général',
        'ACTIVE',
        true,
        searchText,
      ]);
      if (res.rows[0]?.is_insert) totalInserted++; else totalUpdated++;
    }

    // 3. RADIOLOGY (NGAP)
    console.log(`🩻 Seeding ${COMPREHENSIVE_RADIOLOGY.length} NGAP radiology protocols...`);
    for (const item of COMPREHENSIVE_RADIOLOGY) {
      const searchText = [item.labelFr, ...(item.synonyms || []), item.code, item.labelAr].filter(Boolean).join(' ');
      const res = await client.query(upsertQuery, [
        'RADIOLOGY_PROTOCOL',
        item.code,
        'NGAP_DZ',
        item.labelFr,
        item.labelAr || null,
        JSON.stringify(item.synonyms || []),
        JSON.stringify(item.payload || {}),
        item.category || 'Imagerie',
        'ACTIVE',
        true,
        searchText,
      ]);
      if (res.rows[0]?.is_insert) totalInserted++; else totalUpdated++;
    }

    // 4. LAB PANELS (NABM)
    console.log(`🧪 Seeding ${COMPREHENSIVE_LAB_PANELS.length} NABM biological panels...`);
    for (const item of COMPREHENSIVE_LAB_PANELS) {
      const searchText = [item.labelFr, ...(item.synonyms || []), item.code, item.labelAr].filter(Boolean).join(' ');
      const res = await client.query(upsertQuery, [
        'LAB_PANEL',
        item.code,
        'NABM_DZ',
        item.labelFr,
        item.labelAr || null,
        JSON.stringify(item.synonyms || []),
        JSON.stringify(item.payload || {}),
        item.category || 'Biologie',
        'ACTIVE',
        true,
        searchText,
      ]);
      if (res.rows[0]?.is_insert) totalInserted++; else totalUpdated++;
    }

    // 5. LETTER TEMPLATES
    console.log(`📝 Seeding ${COMPREHENSIVE_LETTER_TEMPLATES.length} Official medical letter templates...`);
    for (const item of COMPREHENSIVE_LETTER_TEMPLATES) {
      const searchText = [item.labelFr, ...(item.synonyms || []), item.code, item.labelAr].filter(Boolean).join(' ');
      const res = await client.query(upsertQuery, [
        'LETTER_TEMPLATE',
        item.code,
        'SHIFFA_LETTER',
        item.labelFr,
        item.labelAr || null,
        JSON.stringify(item.synonyms || []),
        JSON.stringify(item.payload || {}),
        item.category || 'Certificats',
        'ACTIVE',
        true,
        searchText,
      ]);
      if (res.rows[0]?.is_insert) totalInserted++; else totalUpdated++;
    }

    await client.query('COMMIT');
    console.log('\n✅ TRANSACTION COMMITTED SUCCESSFULLY!');
    console.log(`📊 Total inserted: ${totalInserted} new items`);
    console.log(`🔄 Total updated: ${totalUpdated} updated items`);

    const summary = await client.query('SELECT type, count(*) FROM medical_catalog GROUP BY type ORDER BY count(*) DESC');
    console.log('\n📈 NEW CATALOG TOTALS:');
    console.table(summary.rows);

  } catch (err) {
    await client.query('ROLLBACK');
    console.error('❌ SEED FAILED! Rolled back transaction:', err);
    process.exit(1);
  } finally {
    await client.end();
  }
}

run();
