/**
 * Guided health programs (seeded / upserted at startup by ProgramService).
 * Content is general guidance written to be reviewed by doctors before
 * production; it never replaces a consultation. Each step is dated from the
 * program's anchor: DOB (birth), LMP (last period) or ENROLL (start day).
 */

export type L = { fr: string; en: string; ar: string };

export type StepType = 'LESSON' | 'CHECKLIST' | 'QUIZ' | 'MEASUREMENT' | 'VACCINE' | 'SCREENING' | 'APPOINTMENT' | 'LAB';

export interface SeedStep {
  key: string;
  type: StepType;
  offsetDays: number;
  /** repeat the step every N days, `repeatCount` times (e.g. HbA1c every 3 months) */
  repeatEveryDays?: number;
  repeatCount?: number;
  title: L;
  body?: L;
  items?: L[];
  quiz?: { question: L; options: Array<L & { correct?: boolean }>; explanation: L };
  measurement?: 'weight' | 'height' | 'head' | 'bp' | 'glucose';
  vaccineCode?: string;
  screeningCode?: string;
  specialty?: string;
  labTests?: string[];
}

export interface SeedProgram {
  code: string;
  category: 'PREGNANCY' | 'BABY' | 'CHRONIC' | 'PREVENTION';
  anchor: 'ENROLL' | 'DOB' | 'LMP';
  title: L;
  summary: L;
  /** who it is suggested to */
  audience: { sexes?: Array<'M' | 'F'>; minAgeYears?: number; maxAgeYears?: number; conditionCodes?: string[]; pregnancy?: boolean };
  steps: SeedStep[];
}

const W = 7;
const M = 30;

export const PROGRAMS: SeedProgram[] = [
  {
    code: 'PREGNANCY',
    category: 'PREGNANCY',
    anchor: 'LMP',
    title: { fr: 'Ma grossesse', en: 'My pregnancy', ar: 'حملي' },
    summary: {
      fr: 'Semaine après semaine : consultations, analyses, vaccin et conseils jusqu\'à la naissance.',
      en: 'Week by week: visits, tests, vaccine and advice until the birth.',
      ar: 'أسبوعا بأسبوع: الفحوصات والتحاليل والتلقيح والنصائح حتى الولادة.',
    },
    audience: { sexes: ['F'], pregnancy: true },
    steps: [
      {
        key: 'first_visit', type: 'APPOINTMENT', offsetDays: 8 * W, specialty: 'gynecology',
        title: { fr: 'Première consultation de grossesse', en: 'First pregnancy visit', ar: 'أول فحص للحمل' },
        body: { fr: 'Avant 12 semaines : confirmation, date du terme, premiers conseils.', en: 'Before 12 weeks: confirmation, due date, first advice.', ar: 'قبل 12 أسبوعا: تأكيد الحمل وتحديد موعد الولادة والنصائح الأولى.' },
      },
      {
        key: 'first_labs', type: 'LAB', offsetDays: 9 * W, labTests: ['NFS', 'GROUPAGE', 'GLY', 'SEROLOGIES_PRENATALES'],
        title: { fr: 'Bilan du 1er trimestre', en: 'First-trimester tests', ar: 'تحاليل الثلث الأول' },
        body: { fr: 'Groupe sanguin, NFS, glycémie, sérologies (toxoplasmose, rubéole, hépatite B, VIH, syphilis) selon la prescription de votre médecin.', en: 'Blood group, CBC, glucose, serologies (toxoplasmosis, rubella, hepatitis B, HIV, syphilis) as prescribed.', ar: 'فصيلة الدم، تعداد الدم، السكر، الأمصال (المقوسات، الحصبة الألمانية، التهاب الكبد ب، فيروس نقص المناعة، الزهري) حسب وصفة الطبيب.' },
      },
      {
        key: 'folic', type: 'CHECKLIST', offsetDays: 4 * W,
        title: { fr: 'Les bons réflexes dès le début', en: 'Good habits from the start', ar: 'العادات الجيدة منذ البداية' },
        items: [
          { fr: 'Prendre l\'acide folique prescrit', en: 'Take the prescribed folic acid', ar: 'تناول حمض الفوليك الموصوف' },
          { fr: 'Aucun médicament sans avis médical', en: 'No medicine without medical advice', ar: 'لا دواء دون استشارة طبية' },
          { fr: 'Arrêter le tabac, éviter la fumée', en: 'Stop smoking, avoid smoke', ar: 'التوقف عن التدخين وتجنب الدخان' },
          { fr: 'Bien laver fruits et légumes, viande bien cuite', en: 'Wash fruit and vegetables, cook meat well', ar: 'غسل الفواكه والخضر جيدا وطهي اللحم جيدا' },
        ],
      },
      {
        key: 'quiz_toxo', type: 'QUIZ', offsetDays: 10 * W,
        title: { fr: 'Le saviez-vous ?', en: 'Did you know?', ar: 'هل تعلمين؟' },
        quiz: {
          question: { fr: 'Vous n\'êtes pas immunisée contre la toxoplasmose. Que faire ?', en: 'You are not immune to toxoplasmosis. What should you do?', ar: 'لست محصنة ضد داء المقوسات. ماذا تفعلين؟' },
          options: [
            { fr: 'Éviter la viande peu cuite et bien laver les crudités', en: 'Avoid undercooked meat and wash raw vegetables', ar: 'تجنب اللحم غير المطهو جيدا وغسل الخضر النيئة', correct: true },
            { fr: 'Rien de particulier', en: 'Nothing special', ar: 'لا شيء خاص' },
            { fr: 'Prendre des antibiotiques', en: 'Take antibiotics', ar: 'تناول المضادات الحيوية' },
          ],
          explanation: { fr: 'La toxoplasmose se transmet surtout par la viande peu cuite et la terre (crudités, chats). Votre médecin vous fera contrôler régulièrement.', en: 'Toxoplasmosis mostly spreads through undercooked meat and soil (raw vegetables, cats). Your doctor will check you regularly.', ar: 'ينتقل داء المقوسات خاصة عبر اللحم غير المطهو والتربة (الخضر النيئة، القطط). سيراقبك طبيبك بانتظام.' },
        },
      },
      {
        key: 'echo_t1', type: 'APPOINTMENT', offsetDays: 12 * W, specialty: 'gynecology',
        title: { fr: 'Échographie du 1er trimestre', en: 'First-trimester ultrasound', ar: 'الفحص بالصدى للثلث الأول' },
        body: { fr: 'Entre 11 et 13 semaines.', en: 'Between 11 and 13 weeks.', ar: 'بين 11 و 13 أسبوعا.' },
      },
      {
        key: 'weight_t2', type: 'MEASUREMENT', offsetDays: 16 * W, repeatEveryDays: 4 * W, repeatCount: 6, measurement: 'weight',
        title: { fr: 'Noter mon poids', en: 'Record my weight', ar: 'تسجيل وزني' },
      },
      {
        key: 'bp_t2', type: 'MEASUREMENT', offsetDays: 20 * W, repeatEveryDays: 4 * W, repeatCount: 5, measurement: 'bp',
        title: { fr: 'Noter ma tension', en: 'Record my blood pressure', ar: 'تسجيل ضغطي' },
        body: { fr: 'Maux de tête, vision trouble, gonflement brutal : consultez sans attendre.', en: 'Headache, blurred vision, sudden swelling: see a doctor right away.', ar: 'صداع أو تشوش الرؤية أو انتفاخ مفاجئ: استشيري الطبيب فورا.' },
      },
      {
        key: 'echo_t2', type: 'APPOINTMENT', offsetDays: 22 * W, specialty: 'gynecology',
        title: { fr: 'Échographie morphologique', en: 'Anomaly scan', ar: 'الفحص المورفولوجي بالصدى' },
        body: { fr: 'Vers 22 semaines.', en: 'Around 22 weeks.', ar: 'حوالي 22 أسبوعا.' },
      },
      {
        key: 'glucose_test', type: 'LAB', offsetDays: 24 * W, labTests: ['GLY'],
        title: { fr: 'Dépistage du diabète de grossesse', en: 'Gestational diabetes screening', ar: 'الكشف عن سكري الحمل' },
        body: { fr: 'Entre 24 et 28 semaines, selon la prescription.', en: 'Between 24 and 28 weeks, as prescribed.', ar: 'بين 24 و 28 أسبوعا حسب الوصفة.' },
      },
      {
        key: 'vaccine_dt', type: 'VACCINE', offsetDays: 26 * W, vaccineCode: 'DT_ADULTE',
        title: { fr: 'Vaccin antitétanique', en: 'Tetanus vaccine', ar: 'اللقاح ضد الكزاز' },
        body: { fr: 'À voir avec votre médecin selon vos vaccins antérieurs.', en: 'Check with your doctor based on your previous vaccines.', ar: 'حسب تلقيحاتك السابقة وبعد استشارة الطبيب.' },
      },
      {
        key: 'echo_t3', type: 'APPOINTMENT', offsetDays: 32 * W, specialty: 'gynecology',
        title: { fr: 'Échographie du 3e trimestre', en: 'Third-trimester ultrasound', ar: 'الفحص بالصدى للثلث الثالث' },
      },
      {
        key: 'birth_bag', type: 'CHECKLIST', offsetDays: 34 * W,
        title: { fr: 'Préparer la naissance', en: 'Get ready for the birth', ar: 'التحضير للولادة' },
        items: [
          { fr: 'Choisir la maternité et noter son téléphone', en: 'Choose the maternity ward and note its phone', ar: 'اختيار مصلحة التوليد وتسجيل هاتفها' },
          { fr: 'Valise : papiers, carnet de santé, vêtements bébé', en: 'Bag: papers, health booklet, baby clothes', ar: 'الحقيبة: الوثائق، دفتر الصحة، ملابس الطفل' },
          { fr: 'Connaître les signes de départ (contractions, perte des eaux)', en: 'Know when to go (contractions, waters breaking)', ar: 'معرفة علامات الذهاب (التقلصات، نزول الماء)' },
        ],
      },
      {
        key: 'lesson_signs', type: 'LESSON', offsetDays: 36 * W,
        title: { fr: 'Quand aller aux urgences', en: 'When to go to the emergency room', ar: 'متى تذهبين إلى الاستعجالات' },
        body: { fr: 'Saignement, perte de liquide, fièvre, bébé qui bouge moins, douleur forte et continue : allez à la maternité sans attendre le rendez-vous.', en: 'Bleeding, fluid loss, fever, baby moving less, strong continuous pain: go to the maternity ward without waiting.', ar: 'نزيف، نزول سائل، حمى، قلة حركة الجنين، ألم قوي ومستمر: اذهبي إلى مصلحة التوليد دون انتظار الموعد.' },
      },
    ],
  },
  {
    code: 'BABY',
    category: 'BABY',
    anchor: 'DOB',
    title: { fr: 'Bébé de 0 à 6 ans', en: 'Baby from 0 to 6', ar: 'الطفل من 0 إلى 6 سنوات' },
    summary: {
      fr: 'Vaccins du calendrier national, pesées, mesures et visites pour bien grandir.',
      en: 'National calendar vaccines, weigh-ins, measurements and check-ups to grow well.',
      ar: 'تلقيحات الرزنامة الوطنية والوزن والقياسات والفحوصات لنمو سليم.',
    },
    audience: { maxAgeYears: 6 },
    steps: [
      { key: 'v_birth', type: 'VACCINE', offsetDays: 0, vaccineCode: 'BCG', title: { fr: 'Vaccins de naissance (BCG, hépatite B, polio)', en: 'Birth vaccines (BCG, hepatitis B, polio)', ar: 'تلقيحات الولادة (البي سي جي، التهاب الكبد ب، شلل الأطفال)' } },
      {
        key: 'newborn', type: 'CHECKLIST', offsetDays: 3,
        title: { fr: 'Les premiers jours', en: 'The first days', ar: 'الأيام الأولى' },
        items: [
          { fr: 'Allaitement à la demande', en: 'Breastfeed on demand', ar: 'الرضاعة عند الطلب' },
          { fr: 'Coucher bébé sur le dos', en: 'Put baby to sleep on the back', ar: 'نوم الطفل على الظهر' },
          { fr: 'Fièvre avant 3 mois : consulter en urgence', en: 'Fever before 3 months: see a doctor urgently', ar: 'الحمى قبل 3 أشهر: استشارة عاجلة' },
        ],
      },
      { key: 'g_1m', type: 'MEASUREMENT', offsetDays: 1 * M, repeatEveryDays: 1 * M, repeatCount: 12, measurement: 'weight', title: { fr: 'Pesée du mois', en: 'Monthly weigh-in', ar: 'الوزن الشهري' } },
      { key: 'v_2m', type: 'VACCINE', offsetDays: 61, vaccineCode: 'PENTA', title: { fr: 'Vaccins de 2 mois', en: '2-month vaccines', ar: 'تلقيحات الشهر الثاني' } },
      { key: 'v_4m', type: 'VACCINE', offsetDays: 122, vaccineCode: 'PENTA', title: { fr: 'Vaccins de 4 mois', en: '4-month vaccines', ar: 'تلقيحات الشهر الرابع' } },
      {
        key: 'diversification', type: 'LESSON', offsetDays: 5 * M,
        title: { fr: 'Les premiers aliments', en: 'First foods', ar: 'الأغذية الأولى' },
        body: { fr: 'Vers 6 mois, on introduit les aliments un par un, en purée, sans sel ni sucre ajoutés. Le lait reste l\'aliment principal jusqu\'à 1 an.', en: 'Around 6 months, introduce foods one at a time, mashed, with no added salt or sugar. Milk stays the main food until 1 year.', ar: 'حوالي 6 أشهر تدخل الأغذية واحدا تلو الآخر، مهروسة، دون ملح أو سكر. يبقى الحليب الغذاء الرئيسي حتى سنة.' },
      },
      { key: 'v_11m', type: 'VACCINE', offsetDays: 335, vaccineCode: 'ROR', title: { fr: 'Vaccin ROR (rougeole)', en: 'MMR vaccine (measles)', ar: 'لقاح الحصبة' } },
      { key: 'visit_12m', type: 'APPOINTMENT', offsetDays: 365, specialty: 'pediatrics', title: { fr: 'Visite de 1 an', en: '1-year check-up', ar: 'فحص السنة الأولى' } },
      {
        key: 'quiz_fever', type: 'QUIZ', offsetDays: 13 * M,
        title: { fr: 'Fièvre de bébé', en: 'Baby\'s fever', ar: 'حمى الطفل' },
        quiz: {
          question: { fr: 'Bébé a 39 °C mais joue et boit bien. Que faire ?', en: 'Baby has 39 °C but plays and drinks well. What do you do?', ar: 'حرارة الطفل 39 درجة لكنه يلعب ويشرب جيدا. ماذا تفعل؟' },
          options: [
            { fr: 'Le découvrir, le faire boire, paracétamol à la bonne dose, surveiller', en: 'Undress lightly, give drinks, correct paracetamol dose, watch', ar: 'تخفيف ملابسه، إعطاؤه الماء، الباراسيتامول بالجرعة المناسبة، المراقبة', correct: true },
            { fr: 'Le couvrir pour le faire transpirer', en: 'Cover him to make him sweat', ar: 'تغطيته ليعرق' },
            { fr: 'Donner un antibiotique de la maison', en: 'Give an antibiotic from home', ar: 'إعطاؤه مضادا حيويا من المنزل' },
          ],
          explanation: { fr: 'Consultez si la fièvre dure plus de 48 h, si bébé a moins de 3 mois, est somnolent, a des boutons qui ne s\'effacent pas ou respire mal.', en: 'See a doctor if fever lasts over 48 h, if baby is under 3 months, drowsy, has spots that do not fade or breathes badly.', ar: 'استشر الطبيب إذا دامت الحمى أكثر من 48 ساعة أو كان الطفل أقل من 3 أشهر أو نعسانا أو ظهرت بقع لا تختفي أو صعوبة في التنفس.' },
        },
      },
      { key: 'v_18m', type: 'VACCINE', offsetDays: 548, vaccineCode: 'ROR', title: { fr: 'Rappels de 18 mois', en: '18-month boosters', ar: 'تذكير 18 شهرا' } },
      { key: 'g_2y', type: 'MEASUREMENT', offsetDays: 730, repeatEveryDays: 182, repeatCount: 8, measurement: 'height', title: { fr: 'Mesurer la taille', en: 'Measure height', ar: 'قياس الطول' } },
      { key: 'dental_3y', type: 'APPOINTMENT', offsetDays: 3 * 365, specialty: 'dentistry', title: { fr: 'Premier contrôle dentaire', en: 'First dental check-up', ar: 'أول فحص للأسنان' } },
      { key: 'vision_4y', type: 'SCREENING', offsetDays: 4 * 365, screeningCode: 'VISION_CHILD', title: { fr: 'Contrôle de la vue', en: 'Eyesight check', ar: 'فحص النظر' } },
      { key: 'v_6y', type: 'VACCINE', offsetDays: 6 * 365, vaccineCode: 'DT_ENFANT', title: { fr: 'Rappels de 6 ans', en: '6-year boosters', ar: 'تذكير 6 سنوات' } },
    ],
  },
  {
    code: 'DIABETES',
    category: 'CHRONIC',
    anchor: 'ENROLL',
    title: { fr: 'Vivre avec le diabète', en: 'Living with diabetes', ar: 'التعايش مع السكري' },
    summary: {
      fr: 'HbA1c tous les 3 mois, yeux, reins et pieds chaque année, et les bons gestes au quotidien.',
      en: 'HbA1c every 3 months, eyes, kidneys and feet every year, and daily good habits.',
      ar: 'الهيموغلوبين السكري كل 3 أشهر، والعيون والكلى والقدمان كل سنة، والعادات اليومية الجيدة.',
    },
    audience: { conditionCodes: ['E10', 'E11', 'E14'] },
    steps: [
      {
        key: 'basics', type: 'LESSON', offsetDays: 0,
        title: { fr: 'Les bases', en: 'The basics', ar: 'الأساسيات' },
        body: { fr: 'Le but est de garder la glycémie stable : traitement pris chaque jour, repas réguliers, activité physique, et contrôles réguliers. Une glycémie très haute ou très basse avec malaise doit faire consulter.', en: 'The goal is stable blood sugar: treatment every day, regular meals, physical activity and regular check-ups. Very high or very low sugar with feeling unwell needs a doctor.', ar: 'الهدف هو استقرار السكر: العلاج كل يوم، وجبات منتظمة، نشاط بدني ومراقبة منتظمة. السكر المرتفع جدا أو المنخفض جدا مع التوعك يستدعي استشارة الطبيب.' },
      },
      { key: 'glucose_log', type: 'MEASUREMENT', offsetDays: 7, repeatEveryDays: 7, repeatCount: 12, measurement: 'glucose', title: { fr: 'Noter ma glycémie de la semaine', en: 'Record this week\'s blood sugar', ar: 'تسجيل سكر هذا الأسبوع' } },
      { key: 'hba1c', type: 'LAB', offsetDays: 90, repeatEveryDays: 90, repeatCount: 4, labTests: ['HBA1C'], title: { fr: 'HbA1c', en: 'HbA1c', ar: 'الهيموغلوبين السكري' } },
      { key: 'eyes', type: 'SCREENING', offsetDays: 30, screeningCode: 'DIABETES_EYES', title: { fr: 'Fond d\'œil de l\'année', en: 'Yearly eye exam', ar: 'فحص قاع العين السنوي' } },
      { key: 'kidneys', type: 'LAB', offsetDays: 60, labTests: ['BILAN_RENAL'], title: { fr: 'Bilan rénal de l\'année', en: 'Yearly kidney tests', ar: 'تحاليل الكلى السنوية' } },
      {
        key: 'feet', type: 'CHECKLIST', offsetDays: 14,
        title: { fr: 'Prendre soin de mes pieds', en: 'Look after my feet', ar: 'العناية بقدمي' },
        items: [
          { fr: 'Regarder mes pieds chaque jour', en: 'Check my feet every day', ar: 'فحص قدمي كل يوم' },
          { fr: 'Ne pas marcher pieds nus', en: 'Do not walk barefoot', ar: 'عدم المشي حافيا' },
          { fr: 'Montrer toute plaie au médecin', en: 'Show any wound to the doctor', ar: 'إظهار أي جرح للطبيب' },
        ],
      },
      {
        key: 'quiz_hypo', type: 'QUIZ', offsetDays: 21,
        title: { fr: 'L\'hypoglycémie', en: 'Low blood sugar', ar: 'انخفاض السكر' },
        quiz: {
          question: { fr: 'Sueurs, tremblements, faim soudaine : que faire tout de suite ?', en: 'Sweating, shaking, sudden hunger: what do you do right away?', ar: 'تعرق، ارتجاف، جوع مفاجئ: ماذا تفعل فورا؟' },
          options: [
            { fr: 'Prendre du sucre (3 morceaux ou un jus), puis contrôler', en: 'Take sugar (3 cubes or a juice), then check', ar: 'تناول السكر (3 قطع أو عصير) ثم المراقبة', correct: true },
            { fr: 'Prendre une dose de traitement en plus', en: 'Take an extra dose of treatment', ar: 'أخذ جرعة إضافية من العلاج' },
            { fr: 'Attendre le prochain repas', en: 'Wait for the next meal', ar: 'انتظار الوجبة القادمة' },
          ],
          explanation: { fr: 'Resucrez-vous puis recontrôlez 15 minutes après. Parlez-en à votre médecin si cela se répète.', en: 'Take sugar and check again 15 minutes later. Tell your doctor if it happens again.', ar: 'تناول السكر ثم راقب بعد 15 دقيقة. أخبر طبيبك إذا تكرر ذلك.' },
        },
      },
      { key: 'review', type: 'APPOINTMENT', offsetDays: 180, repeatEveryDays: 180, repeatCount: 2, specialty: 'endocrinology', title: { fr: 'Consultation de suivi', en: 'Follow-up visit', ar: 'فحص المتابعة' } },
    ],
  },
  {
    code: 'HYPERTENSION',
    category: 'CHRONIC',
    anchor: 'ENROLL',
    title: { fr: 'Ma tension sous contrôle', en: 'My blood pressure under control', ar: 'ضغطي تحت السيطرة' },
    summary: {
      fr: 'Mesures régulières, moins de sel, bilan annuel et suivi avec votre médecin.',
      en: 'Regular readings, less salt, yearly tests and follow-up with your doctor.',
      ar: 'قياسات منتظمة، ملح أقل، تحاليل سنوية ومتابعة مع طبيبك.',
    },
    audience: { conditionCodes: ['I10'] },
    steps: [
      {
        key: 'how_measure', type: 'LESSON', offsetDays: 0,
        title: { fr: 'Bien mesurer sa tension', en: 'Measure your blood pressure well', ar: 'قياس الضغط بشكل صحيح' },
        body: { fr: 'Assis, au calme depuis 5 minutes, bras posé à hauteur du cœur. Deux mesures le matin et deux le soir, 3 jours de suite, avant la consultation.', en: 'Seated, rested for 5 minutes, arm at heart level. Two readings morning and evening, 3 days in a row, before the visit.', ar: 'جالسا، بعد 5 دقائق من الراحة، الذراع في مستوى القلب. قياسان صباحا وقياسان مساء لمدة 3 أيام قبل الفحص.' },
      },
      { key: 'bp_log', type: 'MEASUREMENT', offsetDays: 7, repeatEveryDays: 14, repeatCount: 12, measurement: 'bp', title: { fr: 'Noter ma tension', en: 'Record my blood pressure', ar: 'تسجيل ضغطي' } },
      {
        key: 'salt', type: 'CHECKLIST', offsetDays: 3,
        title: { fr: 'Moins de sel au quotidien', en: 'Less salt every day', ar: 'ملح أقل يوميا' },
        items: [
          { fr: 'Ne pas resaler à table', en: 'Do not add salt at the table', ar: 'عدم إضافة الملح على المائدة' },
          { fr: 'Limiter pain, fromages, charcuterie, conserves', en: 'Limit bread, cheese, cured meats, canned food', ar: 'التقليل من الخبز والجبن واللحوم المصنعة والمعلبات' },
          { fr: '30 minutes de marche par jour', en: '30 minutes of walking a day', ar: '30 دقيقة مشي يوميا' },
        ],
      },
      { key: 'labs', type: 'LAB', offsetDays: 30, labTests: ['BILAN_RENAL', 'IONOGRAMME', 'BILAN_LIPIDIQUE', 'GLY'], title: { fr: 'Bilan annuel', en: 'Yearly tests', ar: 'التحاليل السنوية' } },
      { key: 'review', type: 'APPOINTMENT', offsetDays: 90, repeatEveryDays: 120, repeatCount: 3, specialty: 'cardiology', title: { fr: 'Consultation de suivi', en: 'Follow-up visit', ar: 'فحص المتابعة' } },
    ],
  },
  {
    code: 'PREVENTION_ADULT',
    category: 'PREVENTION',
    anchor: 'ENROLL',
    title: { fr: 'Mes dépistages', en: 'My screenings', ar: 'كشوفاتي' },
    summary: {
      fr: 'Les contrôles recommandés pour votre âge, au bon moment.',
      en: 'The check-ups recommended for your age, at the right time.',
      ar: 'الفحوصات الموصى بها لعمرك في الوقت المناسب.',
    },
    audience: { minAgeYears: 18 },
    steps: [
      { key: 'bp', type: 'SCREENING', offsetDays: 0, screeningCode: 'BLOOD_PRESSURE', title: { fr: 'Tension artérielle', en: 'Blood pressure', ar: 'ضغط الدم' } },
      { key: 'glycemia', type: 'SCREENING', offsetDays: 7, screeningCode: 'GLYCEMIA', title: { fr: 'Glycémie', en: 'Blood sugar', ar: 'السكر في الدم' } },
      { key: 'lipids', type: 'SCREENING', offsetDays: 14, screeningCode: 'LIPIDS', title: { fr: 'Cholestérol', en: 'Cholesterol', ar: 'الكولسترول' } },
      { key: 'dental', type: 'SCREENING', offsetDays: 21, screeningCode: 'DENTAL', title: { fr: 'Dentiste', en: 'Dentist', ar: 'طبيب الأسنان' } },
      { key: 'cervical', type: 'SCREENING', offsetDays: 30, screeningCode: 'CERVICAL', title: { fr: 'Frottis', en: 'Cervical smear', ar: 'مسحة عنق الرحم' } },
      { key: 'mammo', type: 'SCREENING', offsetDays: 45, screeningCode: 'MAMMOGRAPHY', title: { fr: 'Mammographie', en: 'Mammography', ar: 'تصوير الثدي' } },
      { key: 'colon', type: 'SCREENING', offsetDays: 60, screeningCode: 'COLORECTAL', title: { fr: 'Cancer colorectal', en: 'Colorectal cancer', ar: 'سرطان القولون' } },
      { key: 'vaccines', type: 'VACCINE', offsetDays: 75, vaccineCode: 'DT_ADULTE', title: { fr: 'Rappel antitétanique', en: 'Tetanus booster', ar: 'تذكير اللقاح ضد الكزاز' } },
    ],
  },
];
