const { Client } = require('pg');
const dotenv = require('dotenv');

dotenv.config();

const dbConfig = {
  host: process.env.DB_HOST || 'localhost',
  port: parseInt(process.env.DB_PORT || '5432', 10),
  user: process.env.DB_USERNAME || 'postgres',
  password: process.env.DB_PASSWORD || '',
  database: process.env.DB_NAME || 'shiffa',
};

const articles = [
  // ══════════════════════════════════════════════════════════════
  // DIABETES (FR, EN, AR)
  // ══════════════════════════════════════════════════════════════
  {
    translationGroupId: "diabetes-type-2",
    language: "fr",
    title: "Comprendre et vivre avec le Diabète de type 2",
    subtitle: "Guide essentiel sur l'alimentation, l'activité physique et le suivi glycémique",
    slug: "comprendre-et-vivre-avec-le-diabete-de-type-2",
    category: "DIABETES",
    readingLevel: "EASY",
    readingTimeMinutes: 5,
    coverImageUrl: "https://images.unsplash.com/photo-1505751172876-fa1923c5c528?auto=format&fit=crop&w=1200&q=80",
    tags: ["diabète", "glycémie", "alimentation", "insuline", "santé"],
    summary: "Le diabète de type 2 touche des millions de personnes. Découvrez les gestes simples du quotidien pour stabiliser votre glycémie et prévenir les complications à long terme.",
    body: `
## Qu'est-ce que le Diabète de type 2 ?

Le diabète de type 2 est une maladie chronique caractérisée par une hyperglycémie, c'est-à-dire un taux de sucre trop élevé dans le sang. Il survient lorsque le corps devient résistant à l'insuline ou n'en produit plus suffisamment.

### Les symptômes d'alerte fréquents :
* Une soif excessive et bouche sèche inhabituelle
* Un besoin fréquent d'uriner, particulièrement la nuit
* Une fatigue inexpliquée et persistante
* Une cicatrisation plus lente des plaies

---

## Les 3 piliers de la prise en charge

### 1. Une alimentation équilibrée et variée
Privilégiez les aliments à **faible indice glycémique** : légumes verts, légumineuses (lentilles, pois chiches), céréales complètes et fruits frais avec modération. Limitez les boissons sucrées, sodas et produits ultra-transformés.

### 2. Une activité physique régulière
30 minutes de marche rapide par jour suffisent pour améliorer la sensibilité de vos cellules à l'insuline et faire baisser naturellement votre glycémie.

### 3. Le suivi médical et l'observance thérapeutique
Prenez vos traitements antidiabétiques à heure fixe, surveillez votre hémoglobine glyquée (HbA1c) tous les 3 mois en accord avec votre médecin traitant.
    `.trim()
  },
  {
    translationGroupId: "diabetes-type-2",
    language: "en",
    title: "Living Well with Type 2 Diabetes: Daily Management Guide",
    subtitle: "Nutrition, physical exercise, and blood glucose tracking essentials",
    slug: "living-well-with-type-2-diabetes-guide",
    category: "DIABETES",
    readingLevel: "EASY",
    readingTimeMinutes: 5,
    coverImageUrl: "https://images.unsplash.com/photo-1505751172876-fa1923c5c528?auto=format&fit=crop&w=1200&q=80",
    tags: ["diabetes", "blood sugar", "nutrition", "insulin", "health"],
    summary: "Type 2 diabetes affects millions worldwide. Learn practical daily habits to keep your blood glucose in target range and prevent long-term complications.",
    body: `
## What is Type 2 Diabetes?

Type 2 diabetes is a chronic condition that affects the way your body metabolizes sugar (glucose). The pancreas either does not produce enough insulin or cells become resistant to its action.

### Common Warning Signs:
* Frequent urination, especially at night
* Increased thirst and dry mouth
* Unexplained persistent fatigue
* Slow-healing sores or cuts

---

## The 3 Pillars of Daily Care

### 1. Balanced Low-Glycemic Nutrition
Focus on fiber-rich vegetables, whole grains, lentils, and lean proteins. Limit refined sugars, sugary sodas, and ultra-processed snacks.

### 2. Daily Physical Activity
A 30-minute brisk walk daily dramatically improves cellular insulin sensitivity, helping muscles clear glucose from your bloodstream naturally.

### 3. Medication Adherence & Routine Checks
Take prescribed antidiabetic medications at consistent times each day, and have your HbA1c checked every three months.
    `.trim()
  },
  {
    translationGroupId: "diabetes-type-2",
    language: "ar",
    title: "دليل التعايش الصحي مع مرض السكري من النوع الثاني",
    subtitle: "إرشادات عملية حول التغذية السليمة، النشاط البدني ومراقبة نسبة السكر في الدم",
    slug: "dalil-al-taayush-ma-marad-al-sukari-type-2",
    category: "DIABETES",
    readingLevel: "EASY",
    readingTimeMinutes: 5,
    coverImageUrl: "https://images.unsplash.com/photo-1505751172876-fa1923c5c528?auto=format&fit=crop&w=1200&q=80",
    tags: ["السكري", "الأنسولين", "التغذية", "الصحة", "سكر الدم"],
    summary: "يعد مرض السكري من النوع الثاني من أكثر الأمراض المزمنة انتشاراً. تعرف على الخطوات اليومية البسيطة للحفاظ على استقرار السكر وتجنب المضاعفات.",
    body: `
## ما هو مرض السكري من النوع الثاني؟

يحدث السكري من النوع الثاني عندما تصبح خلايا الجسم مقاومة للأنسولين أو عندما يعجز البنكرياس عن إفراز كميات كافية منه، مما يؤدي إلى ارتفاع مستوى الجلوكوز في مجرى الدم.

### الأعراض الشائعة التي تستدعي الانتباه:
* العطش الشديد وجفاف الحلق غير المعتاد
* كثرة التبول خاصة أثناء الليل
* الشعور بالإرهاق والتعب المستمر بدون مجهود
* بطء التئام الجروح والخدوش

---

## الركائز الثلاث للسيطرة على المرض

### 1. التغذية المتوازنة والصحية
ركز على الخضروات الورقية، البقوليات كالعدس والحمص، الحبوب الكاملة مع تجنب المشروبات الغازية والسكريات المكررة والوجبات السريعة.

### 2. ممارسة النشاط البدني بانتظام
المشي السريع لمدة 30 دقيقة يومياً يساعد العضلات على حرق السكر ويزيد من استجابة الخلايا للأنسولين بشكل طبيعي وفعال.

### 3. الالتزام بمواعيد الدواء والفحوصات
تناول أدويتك في أوقاتها المحددة بدقة، واحرص على فحص السكر التراكمي (HbA1c) كل ثلاثة أشهر تحت إشراف طبيبك المعالج.
    `.trim()
  },

  // ══════════════════════════════════════════════════════════════
  // HYPERTENSION (FR, EN, AR)
  // ══════════════════════════════════════════════════════════════
  {
    translationGroupId: "hypertension",
    language: "fr",
    title: "Hypertension Artérielle : Le 'tueur silencieux' sous contrôle",
    subtitle: "Comment mesurer, réduire et surveiller sa tension artérielle au quotidien",
    slug: "hypertension-arterielle-le-tueur-silencieux",
    category: "HYPERTENSION",
    readingLevel: "MEDIUM",
    readingTimeMinutes: 6,
    coverImageUrl: "https://images.unsplash.com/photo-1576091160399-112ba8d25d1d?auto=format&fit=crop&w=1200&q=80",
    tags: ["tension", "cœur", "sel", "hypertension", "cardiologie"],
    summary: "L'hypertension ne provoque souvent aucun symptôme perceptible mais fatigue silencieusement le cœur et les artères. Apprenez comment la détecter et la maîtriser.",
    body: `
## Pourquoi surveiller sa tension artérielle ?

L'hypertension artérielle (HTA) est définie par une pression artérielle systolique supérieure ou égale à 140 mmHg et/ou une pression diastolique supérieure ou égale à 90 mmHg, mesurée au repos.

### Les facteurs de risque modifiables :
* **La consommation excessive de sel :** Réduire le sel à moins de 5g par jour fait baisser la tension de plusieurs millimètres de mercure.
* **Le surpoids et la sédentarité :** La perte de quelques kilos allège la charge imposée au myocarde.
* **Le stress chronique et le tabagisme :** La nicotine contracte instantanément les vaisseaux sanguins.

---

## Conseils pratiques d'automesure à domicile
1. Mesurez votre tension au repos, assis depuis au moins 5 minutes.
2. Posez le bras sur la table à hauteur du cœur.
3. Appliquez la **règle des 3** : 3 mesures le matin avant le petit-déjeuner, 3 mesures le soir avant le coucher, pendant 3 jours consécutifs.
    `.trim()
  },
  {
    translationGroupId: "hypertension",
    language: "en",
    title: "Hypertension: Taking Control of the 'Silent Killer'",
    subtitle: "How to measure, reduce, and monitor your blood pressure effectively",
    slug: "hypertension-taking-control-silent-killer",
    category: "HYPERTENSION",
    readingLevel: "MEDIUM",
    readingTimeMinutes: 6,
    coverImageUrl: "https://images.unsplash.com/photo-1576091160399-112ba8d25d1d?auto=format&fit=crop&w=1200&q=80",
    tags: ["blood pressure", "heart", "sodium", "hypertension", "cardiology"],
    summary: "High blood pressure rarely causes obvious symptoms, yet it silently strains your heart and blood vessels. Learn how to track and manage it.",
    body: `
## Understanding High Blood Pressure

Hypertension is diagnosed when resting systolic pressure reaches 140 mmHg or higher, or diastolic pressure reaches 90 mmHg or higher.

### Modifiable Lifestyle Risk Factors:
* **Excess Dietary Sodium:** Lowering salt intake to under 5g per day significantly drops systolic pressure.
* **Weight and Inactivity:** Even modest weight reduction relieves significant stress on cardiac walls.
* **Smoking and Stress:** Nicotine triggers immediate vascular constriction and artery stiffening.

---

## Home Blood Pressure Measurement Protocol
1. Rest quietly in a chair with back support for 5 minutes before reading.
2. Rest your arm on a flat surface at heart level.
3. Use the **Rule of 3s**: 3 measurements in the morning, 3 in the evening, over 3 consecutive days.
    `.trim()
  },
  {
    translationGroupId: "hypertension",
    language: "ar",
    title: "ارتفاع ضغط الدم: كيف تسيطر على 'القاتل الصامت'",
    subtitle: "طرق القياس الدقيقة، العوامل المسببة، والخطوات اليومية لحماية شرايينك",
    slug: "irtifa-daght-al-dam-al-saytara",
    category: "HYPERTENSION",
    readingLevel: "MEDIUM",
    readingTimeMinutes: 6,
    coverImageUrl: "https://images.unsplash.com/photo-1576091160399-112ba8d25d1d?auto=format&fit=crop&w=1200&q=80",
    tags: ["ضغط الدم", "القلب", "الملح", "الشرايين", "الصحة"],
    summary: "غالباً ما يتطور ارتفاع ضغط الدم دون أي أعراض واضحة، إلا أنه يُجهد القلب والأوعية الدموية ببطء. تعرف على طرق الفحص والوقاية الفعالة.",
    body: `
## لماذا يُسمى ارتفاع ضغط الدم بالقاتل الصامت؟

يُعرّف ارتفاع ضغط الدم بأنه وصول القراءة إلى 140/90 ملم زئبق أو أكثر عند قياسه في وضعية الراحة. وخطورته تكمن في أنه قد يستمر لسنوات دون إظهار أي أعراض واضحة.

### عوامل الخطر التي يمكنك تعديلها:
* **تقليل الملح في الطعام:** الاكتفاء بأقل من ملعقة صغيرة يومياً (5 غرامات) يُحدث فارقاً ملموساً.
* **مكافحة السمنة وقلة الحركة:** إنقاص الوزن الزائد يُخفف العبء المباشر عن عضلة القلب.
* **الإقلاع الفوري عن التدخين:** يتسبب النيكوتين في انقباض فوري لجدران الشرايين ورفع الضغط.

---

## القواعد الصحيحة للقياس المنزلي:
1. اجلس بهدوء لمدة 5 دقائق قبل بدء القياس.
2. ضع ذراعك على طاولة مستوية بحيث يكون الجهاز في مستوى القلب تماماً.
3. طبق **قاعدة الثلاثة**: 3 قياسات صباحاً قبل الإفطار، و3 قياسات مساءً قبل النوم، لمدة 3 أيام متتالية.
    `.trim()
  },

  // ══════════════════════════════════════════════════════════════
  // HEART HEALTH (FR, EN, AR)
  // ══════════════════════════════════════════════════════════════
  {
    translationGroupId: "heart-health",
    language: "fr",
    title: "Santé Cardiovasculaire : Les 7 règles d'or pour des artères saines",
    subtitle: "Prévention de l'infarctus, de l'AVC et des maladies coronariennes",
    slug: "sante-cardiovasculaire-les-7-regles-dor",
    category: "HEART",
    readingLevel: "MEDIUM",
    readingTimeMinutes: 5,
    coverImageUrl: "https://images.unsplash.com/photo-1505751172876-fa1923c5c528?auto=format&fit=crop&w=1200&q=80",
    tags: ["cœur", "infarctus", "AVC", "cholestérol", "cardiologie"],
    summary: "80% des accidents cardiovasculaires prématurés pourraient être évités par de simples changements de mode de vie. Faites le point sur vos facteurs protecteurs.",
    body: `
## Protéger son cœur tout au long de sa vie

Le cœur bat environ 100 000 fois par jour pour alimenter tous nos organes en oxygène. Prendre soin de son capital cardiaque commence par des habitudes quotidiennes simples.

### Les 7 réflexes protecteurs :
1. **Arrêter le tabac :** Dès un an après l'arrêt, le risque d'infarctus est divisé par deux.
2. **Surveiller son cholestérol :** Notamment le LDL-cholestérol qui peut former des plaques d'athérome.
3. **Bouger chaque jour :** Privilégier les escaliers, la marche et les loisirs actifs.
4. **Maintenir un tour de taille stable :** La graisse abdominale est particulièrement nocive pour les artères.
5. **Dormir 7 à 8 heures par nuit :** Le manque de sommeil perturbe la régulation de la tension artérielle.
6. **Limiter la caféine et les excitants en soirée.**
7. **Faire un bilan de santé annuel** dès l'âge de 40 ans.
    `.trim()
  },
  {
    translationGroupId: "heart-health",
    language: "en",
    title: "Cardiovascular Health: 7 Golden Rules for Strong Arteries",
    subtitle: "Essential steps to prevent heart attacks, strokes, and arterial buildup",
    slug: "cardiovascular-health-7-golden-rules",
    category: "HEART",
    readingLevel: "MEDIUM",
    readingTimeMinutes: 5,
    coverImageUrl: "https://images.unsplash.com/photo-1505751172876-fa1923c5c528?auto=format&fit=crop&w=1200&q=80",
    tags: ["heart", "cardiology", "stroke", "cholesterol", "prevention"],
    summary: "Up to 80% of premature cardiovascular events are preventable through lifestyle choices. Discover the foundational habits for a healthy heart.",
    body: `
## Protecting Your Heart for a Lifetime

Your heart beats over 100,000 times each day, delivering oxygen throughout your body. Protecting it starts with practical daily decisions.

### 7 Key Cardiovascular Protectors:
1. **Eliminate Tobacco:** Within one year of quitting, your heart attack risk drops by half.
2. **Manage LDL Cholesterol:** Prevent arterial plaque buildup through fiber and healthy fats.
3. **Daily Aerobic Movement:** Choose brisk walking, stairs, and active leisure.
4. **Monitor Waist Circumference:** Abdominal fat actively releases inflammatory cytokines.
5. **Prioritize 7-8 Hours of Sleep:** Sleep deprivation spikes blood pressure and cortisol.
6. **Minimize Refined Sugars and Trans Fats.**
7. **Annual Checkups after 40:** Monitor lipid profiles and resting electrocardiograms.
    `.trim()
  },
  {
    translationGroupId: "heart-health",
    language: "ar",
    title: "صحة القلب والأوعية الدموية: 7 قواعد ذهبية لشرايين سليمة",
    subtitle: "طرق الوقاية من النوبات القلبية، السكتات الدماغية، وتصلب الشرايين",
    slug: "sihat-al-qalb-7-qawaed-dhahabiya",
    category: "HEART",
    readingLevel: "MEDIUM",
    readingTimeMinutes: 5,
    coverImageUrl: "https://images.unsplash.com/photo-1505751172876-fa1923c5c528?auto=format&fit=crop&w=1200&q=80",
    tags: ["القلب", "الشرايين", "الكوليسترول", "الجلطة", "الصحة"],
    summary: "تؤكد المنظمات الصحية العالمية أن 80% من أمراض القلب المبكرة يمكن تجنبها عبر خيارات نمط الحياة السليمة. إليك أهم القواعد للحفاظ على قلبك.",
    body: `
## كيف تحافظ على صحة قلبك وشرايينك؟

ينبض القلب البشري ما يقارب 100,000 مرة يومياً ليضخ الدم والأكسجين إلى سائر أعضاء الجسم. العناية بهذا العضو الحيوي تبدأ من قراراتك اليومية البسيطة.

### القواعد الذهبية السبع:
1. **الامتناع التام عن التدخين:** ينخفض خطر الإصابة بالنوبة القلبية إلى النصف بعد عام واحد فقط من الإقلاع.
2. **مراقبة الكوليسترول الضار (LDL):** لمنع تراكم الدهون على جدران الشرايين التاجية.
3. **ممارسة المشي يومياً:** 30 دقيقة من الحركة النشطة تحسن كفاءة الدورة الدموية.
4. **مراقبة محيط الخصر:** الدهون المتراكمة في منطقة البطن تفرز مواد تضر بصحة الأوعية.
5. **النوم الكافي (7 إلى 8 ساعات):** قلة النوم تؤدي إلى اضطراب ضغط الدم وارتفاع هرمونات الإجهاد.
6. **الحد من الأطعمة المصنعة والدهون المشبعة.**
7. **إجراء الفحص الدوري الشامل** سنوياً بعد سن الأربعين.
    `.trim()
  },

  // ══════════════════════════════════════════════════════════════
  // NUTRITION (FR, EN, AR)
  // ══════════════════════════════════════════════════════════════
  {
    translationGroupId: "nutrition-mediterranean",
    language: "fr",
    title: "Les bienfaits du régime méditerranéen pour votre cœur",
    subtitle: "Des choix nutritionnels simples inspirés de nos traditions locales",
    slug: "bienfaits-regime-mediterraneen-coeur",
    category: "NUTRITION",
    readingLevel: "EASY",
    readingTimeMinutes: 4,
    coverImageUrl: "https://images.unsplash.com/photo-1498837167922-ddd27525d352?auto=format&fit=crop&w=1200&q=80",
    tags: ["nutrition", "cœur", "huile d'olive", "régime méditerranéen", "légumes"],
    summary: "Riche en antioxydants, en fibres et en graisses saines, la cuisine méditerranéenne protège le système cardiovasculaire et favorise la longévité.",
    body: `
## Une alimentation saine et savoureuse

Le modèle alimentaire méditerranéen est reconnu par l'Organisation Mondiale de la Santé (OMS) comme l'un des plus bénéfiques pour préserver les artères et réduire le cholestérol LDL.

### Les aliments phares du quotidien :
* **L'huile d'olive vierge extra :** Source majeure d'acides gras mono-insaturés et de polyphénols protecteurs.
* **Les légumineuses :** Lentilles, haricots blancs et fèves apportent des protéines végétales sans cholestérol.
* **Les poissons gras :** Sardines, maquereaux et anchois sont riches en oméga-3 anti-inflammatoires.
* **Les herbes et épices :** Coriandre, persil, curcuma et ail rehaussent le goût tout en réduisant le besoin de sel.
    `.trim()
  },
  {
    translationGroupId: "nutrition-mediterranean",
    language: "en",
    title: "The Mediterranean Diet: Proven Heart and Longevity Benefits",
    subtitle: "Nutritional insights based on traditional regional eating patterns",
    slug: "mediterranean-diet-heart-longevity-benefits",
    category: "NUTRITION",
    readingLevel: "EASY",
    readingTimeMinutes: 4,
    coverImageUrl: "https://images.unsplash.com/photo-1498837167922-ddd27525d352?auto=format&fit=crop&w=1200&q=80",
    tags: ["nutrition", "diet", "olive oil", "heart health", "wellness"],
    summary: "Packed with polyphenols, omega-3s, and dietary fiber, the Mediterranean pattern has decades of scientific backing for cardiovascular protection.",
    body: `
## Why Science Loves the Mediterranean Table

Extensive clinical trials confirm that the traditional Mediterranean diet reduces major cardiovascular events and promotes healthy metabolic aging.

### Core Nutritional Staples:
* **Extra Virgin Olive Oil:** Premium source of oleic acid and cellular antioxidant polyphenols.
* **Legumes and Pulses:** Lentils, chickpeas, and broad beans deliver rich plant protein with zero saturated fats.
* **Fatty Cold-Water Fish:** Sardines and mackerel provide essential EPA/DHA omega-3 fatty acids.
* **Fresh Aromatic Herbs:** Garlic, turmeric, parsley, and rosemary enhance flavour while naturally replacing salt.
    `.trim()
  },
  {
    translationGroupId: "nutrition-mediterranean",
    language: "ar",
    title: "فوائد النظام الغذائي المتوسطي لصحة القلب والشرايين",
    subtitle: "خيارات غذائية صحية مستوحاة من عاداتنا وتقاليدنا المغاربية والمتوسطية",
    slug: "fawaid-al-nizam-al-ghidhai-al-mutawassiti",
    category: "NUTRITION",
    readingLevel: "EASY",
    readingTimeMinutes: 4,
    coverImageUrl: "https://images.unsplash.com/photo-1498837167922-ddd27525d352?auto=format&fit=crop&w=1200&q=80",
    tags: ["التغذية", "زيت الزيتون", "القلب", "الحمية", "الصحة"],
    summary: "يُعد النظام الغذائي لدول البحر الأبيض المتوسط من أكثر الأنظمة الغذائية فائدة للقلب وطول العمر بفضل غناه بالألياف ومضادات الأكسدة والدهون النافعة.",
    body: `
## لماذا يعد النظام المتوسطي الأفضل لصحتك؟

تؤكد الدراسات السريرية لمنظمة الصحة العالمية أن اتباع نمط الغذاء المتوسطي يقلل بنسبة كبيرة من أمراض الشرايين وتراكم الدهون الضارة في الدم.

### الأطعمة الأساسية لصحتك اليومية:
* **زيت الزيتون البكر الممتاز:** غني بالأحماض الدهنية الأحادية غير المشبعة ومضادات الأكسدة القوية.
* **البقوليات المتنوعة:** العدس، الحمص، والفول توفر بروتينات نباتية وأليافاً دون أي كوليسترول ضار.
* **الأسماك الزيتية:** السردين والماكريل مصدر ممتاز لأحماض أوميغا-3 التي تحمي عضلة القلب وتكافح الالتهابات.
* **الأعشاب الطبيعية والتوابل:** الثوم، الكركم، البقدونس تمنح مذاقاً شهياً وتغنيك عن الإفراط في ملح الطعام.
    `.trim()
  },

  // ══════════════════════════════════════════════════════════════
  // MENTAL HEALTH (FR, EN, AR)
  // ══════════════════════════════════════════════════════════════
  {
    translationGroupId: "mental-health",
    language: "fr",
    title: "Gérer le stress et l'anxiété : techniques fondées sur la science",
    subtitle: "Respiration cohérente, sommeil réparateur et hygiène mentale",
    slug: "gerer-le-stress-et-lanxiete-au-quotidien",
    category: "MENTAL_HEALTH",
    readingLevel: "EASY",
    readingTimeMinutes: 5,
    coverImageUrl: "https://images.unsplash.com/photo-1506126613408-eca07ce68773?auto=format&fit=crop&w=1200&q=80",
    tags: ["santé mentale", "stress", "sommeil", "relaxation", "bien-être"],
    summary: "Le stress chronique affecte la tension, le système immunitaire et le bien-être général. Découvrez des exercices de respiration et des routines efficaces.",
    body: `
## L'impact du stress sur l'organisme

Lorsque le stress devient chronique, l'organisme sécrète en permanence du cortisol et de l'adrénaline, provoquant troubles du sommeil, irritabilité, migraines et baisse des défenses immunitaires.

### La méthode 3-6-5 de cohérence cardiaque :
* **3 fois par jour** (au réveil, avant le déjeuner, en fin d'après-midi)
* **6 respirations par minute** (5 secondes d'inspiration, 5 secondes d'expiration)
* **Pendant 5 minutes**

Cet exercice simple rééquilibre le système nerveux autonome et abaisse instantanément le rythme cardiaque.

### Quand consulter un professionnel ?
Si les angoisses perturbent votre vie professionnelle ou personnelle depuis plus de quelques semaines, parlez-en à un médecin ou un psychologue. Consulter est une démarche de soin essentielle.
    `.trim()
  },
  {
    translationGroupId: "mental-health",
    language: "en",
    title: "Managing Daily Stress and Anxiety: Evidence-Based Techniques",
    subtitle: "Coherent breathing, restorative sleep, and nervous system balance",
    slug: "managing-daily-stress-anxiety-techniques",
    category: "MENTAL_HEALTH",
    readingLevel: "EASY",
    readingTimeMinutes: 5,
    coverImageUrl: "https://images.unsplash.com/photo-1506126613408-eca07ce68773?auto=format&fit=crop&w=1200&q=80",
    tags: ["mental health", "stress", "sleep", "wellness", "mindfulness"],
    summary: "Chronic stress elevates blood pressure and suppresses immune resilience. Practice practical breathing protocols and sleep hygiene steps.",
    body: `
## How Chronic Stress Affects Biology

Ongoing stress keeps cortisol and adrenaline elevated, leading to sleep disruption, cognitive fatigue, and vascular inflammation.

### The 3-6-5 Cardiac Coherence Method:
* **3 times per day** (morning, midday, and late afternoon)
* **6 breath cycles per minute** (5 seconds inhale, 5 seconds exhale)
* **For 5 minutes**

This scientifically proven rhythm resets autonomic balance and lowers heart rate variability stress scores within minutes.
    `.trim()
  },
  {
    translationGroupId: "mental-health",
    language: "ar",
    title: "إدارة التوتر والقلق اليومي: تقنيات علمية مثبتة لراحة البال",
    subtitle: "تمارين التنفس المتوازن، النوم الصحي، والتوازن النفسي العصبي",
    slug: "idarat-al-tawattur-wal-qalaq-tiqniyat",
    category: "MENTAL_HEALTH",
    readingLevel: "EASY",
    readingTimeMinutes: 5,
    coverImageUrl: "https://images.unsplash.com/photo-1506126613408-eca07ce68773?auto=format&fit=crop&w=1200&q=80",
    tags: ["الصحة النفسية", "التوتر", "النوم", "الاسترخاء", "راحة البال"],
    summary: "يؤثر التوتر المزمن سلباً على المناعة وضغط الدم والصحة العامة. اكتشف تمارين التنفس والعادات اليومية التي تعيد التوازن لجهازك العصبي.",
    body: `
## أثر الضغوط النفسية المستمرة على صحتك

عندما يتعرض الجسم للتوتر المستمر، يفرز هرموني الكورتيزول والأدرينالين بكثافة، مما يسبب اضطرابات النوم، الصداع، وضعف مناعة الجسم ضد الأمراض.

### تقنية التنفس المتوازن (طريقة 3-6-5):
* **3 مرات يومياً** (عند الاستيقاظ، قبل الغداء، وفي المساء)
* **6 أنفاس في الدقيقة** (شهيق عميق لمدة 5 ثوانٍ، وزفير بطيء لمدة 5 ثوانٍ)
* **لمدة 5 دقائق متواصلة**

يساعد هذا التمرين العصبي على تهدئة ضربات القلب وخفض التوتر العصبي خلال دقائق معدودة.
    `.trim()
  },

  // ══════════════════════════════════════════════════════════════
  // MEDICATIONS (FR, EN, AR)
  // ══════════════════════════════════════════════════════════════
  {
    translationGroupId: "antibiotics-safety",
    language: "fr",
    title: "Guide du bon usage des antibiotiques",
    subtitle: "Pourquoi ils ne sont pas automatiques et comment éviter les résistances",
    slug: "guide-bon-usage-des-antibiotiques",
    category: "MEDICATIONS",
    readingLevel: "MEDIUM",
    readingTimeMinutes: 4,
    coverImageUrl: "https://images.unsplash.com/photo-1471864190281-a93a3070b6de?auto=format&fit=crop&w=1200&q=80",
    tags: ["médicaments", "antibiotiques", "ordonnance", "bactéries", "santé"],
    summary: "Les antibiotiques sont inefficaces contre les virus comme la grippe ou le rhume. Découvrons ensemble les bonnes pratiques pour préserver leur efficacité.",
    body: `
## Virus ou Bactérie : La distinction cruciale

Les antibiotiques détruisent les bactéries ou bloquent leur prolifération. Ils n'ont **aucun effet sur les virus**, responsables de la grande majorité des angines, rhinites, bronchites aiguës et états grippaux.

### Les règles d'or de l'observance :
1. **Respectez scrupuleusement la durée prescrite :** N'arrêtez jamais votre traitement dès que vous vous sentez mieux.
2. **Ne réutilisez jamais un restant d'antibiotique :** Ne partagez pas vos médicaments avec vos proches sans prescription.
3. **Respectez les horaires et posologies :** Une concentration sanguine régulière garantit l'élimination des bactéries ciblées.
    `.trim()
  },
  {
    translationGroupId: "antibiotics-safety",
    language: "en",
    title: "Antibiotic Safety: Why They Aren't Automatic",
    subtitle: "Understanding bacterial resistance, prescription adherence, and viral differences",
    slug: "antibiotic-safety-why-not-automatic",
    category: "MEDICATIONS",
    readingLevel: "MEDIUM",
    readingTimeMinutes: 4,
    coverImageUrl: "https://images.unsplash.com/photo-1471864190281-a93a3070b6de?auto=format&fit=crop&w=1200&q=80",
    tags: ["medications", "antibiotics", "pharmacy", "health", "safety"],
    summary: "Antibiotics are ineffective against viral illnesses like common colds or the flu. Learn the core principles of antibiotic stewardship.",
    body: `
## Bacteria vs Viruses: A Fundamental Difference

Antibiotics specifically target bacteria. They have **zero therapeutic effect against viral infections**, which cause over 90% of sore throats, common colds, and winter flus.

### Essential Rules for Patients:
1. **Complete Full Prescribed Courses:** Do not stop taking pills early merely because symptoms improve.
2. **Never Keep Leftover Doses for Self-Medication.**
3. **Adhere to Precise Dosage Windows:** Keeping active compound concentrations steady in your blood prevents resistant strains.
    `.trim()
  },
  {
    translationGroupId: "antibiotics-safety",
    language: "ar",
    title: "الدليل الشامل للاستخدام الرشيد للمضادات الحيوية",
    subtitle: "لماذا لا تعالج الفيروسات وكيف نحمي أنفسنا من مشكلة مقاومة البكتيريا",
    slug: "al-dalil-al-shamil-lil-mudadat-al-hayawiya",
    category: "MEDICATIONS",
    readingLevel: "MEDIUM",
    readingTimeMinutes: 4,
    coverImageUrl: "https://images.unsplash.com/photo-1471864190281-a93a3070b6de?auto=format&fit=crop&w=1200&q=80",
    tags: ["الأدوية", "المضادات الحيوية", "الصيدلية", "الصحة", "البكتيريا"],
    summary: "المضادات الحيوية لا تفيد إطلاقاً في علاج العدوى الفيروسية كالإنفلونزا والزكام. تعرف على القواعد الذهبية لتناول الأدوية بأمان.",
    body: `
## الفرق الجوهري بين الفيروسات والبكتيريا

المضادات الحيوية مخصصة فقط لقتل البكتيريا أو كبح نموها، وليس لها **أي تأثير علاجي على الفيروسات** المسببة لمعظم نزلات البرد، والتهابات الحلق، والإنفلونزا الموسمية.

### القواعد الذهبية للاستخدام الآمن:
1. **أكمل مدة العلاج المحددة كاملة:** لا توقف الدواء لمجرد شعورك بالتحسن بعد يومين.
2. **لا تستخدم بقايا مضادات حيوية سابقة دون وصفة طبية جديدة.**
3. **التزم بالمواقيت المحددة للجرعات:** الحفاظ على مستوى الدواء في الدم يضمن القضاء التام على الميكروب ويمنع مناعته.
    `.trim()
  }
];

async function seed() {
  console.log(`\n📚 === SEEDING MULTILINGUAL HEALTH ARTICLES (FR, EN, AR) ===`);
  const client = new Client(dbConfig);

  try {
    await client.connect();
    console.log(`✅ Connected to DB: ${dbConfig.database} on ${dbConfig.host}`);

    let inserted = 0;
    let updated = 0;

    for (const art of articles) {
      const checkRes = await client.query('SELECT id FROM health_article WHERE slug = $1', [art.slug]);

      if (checkRes.rows.length > 0) {
        await client.query(
          `UPDATE health_article 
           SET title = $1, subtitle = $2, summary = $3, body = $4, category = $5, 
               "readingLevel" = $6, "readingTimeMinutes" = $7, "coverImageUrl" = $8, 
               tags = $9, language = $10, "translationGroupId" = $11, 
               "isPublished" = true, "updatedAt" = NOW()
           WHERE slug = $12`,
          [
            art.title,
            art.subtitle,
            art.summary,
            art.body,
            art.category,
            art.readingLevel,
            art.readingTimeMinutes,
            art.coverImageUrl,
            art.tags.join(','),
            art.language,
            art.translationGroupId,
            art.slug
          ]
        );
        updated++;
        console.log(`🔄 [${art.language.toUpperCase()}] Updated: "${art.title}"`);
      } else {
        await client.query(
          `INSERT INTO health_article 
           (id, title, subtitle, summary, body, category, "readingLevel", slug, "coverImageUrl", "readingTimeMinutes", tags, language, "translationGroupId", "isPublished", "createdAt", "updatedAt")
           VALUES (gen_random_uuid(), $1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, true, NOW(), NOW())`,
          [
            art.title,
            art.subtitle,
            art.summary,
            art.body,
            art.category,
            art.readingLevel,
            art.slug,
            art.coverImageUrl,
            art.readingTimeMinutes,
            art.tags.join(','),
            art.language,
            art.translationGroupId
          ]
        );
        inserted++;
        console.log(`✨ [${art.language.toUpperCase()}] Inserted: "${art.title}"`);
      }
    }

    const totalRes = await client.query('SELECT language, count(*) FROM health_article GROUP BY language ORDER BY language');
    console.log(`\n🎉 Seed finished! Summary by language:`);
    totalRes.rows.forEach(r => console.log(`   - ${r.language.toUpperCase()}: ${r.count} articles`));
  } catch (err) {
    console.error(`❌ Seeding failed:`, err);
  } finally {
    await client.end();
  }
}

seed();
