const { Client } = require('pg');
const dotenv = require('dotenv');

dotenv.config();

const isDryRun = process.argv.includes('--dry-run');

const dbConfig = {
  host: process.env.DB_HOST || process.env.GLOBAL_DB_HOST || '127.0.0.1',
  port: parseInt(process.env.DB_PORT || process.env.GLOBAL_DB_PORT || '5432', 10),
  user: process.env.DB_USERNAME || process.env.GLOBAL_DB_USERNAME || 'postgres',
  password: process.env.DB_PASSWORD || process.env.GLOBAL_DB_PASSWORD || '',
  database: process.env.DB_NAME || process.env.GLOBAL_DB_NAME || 'shiffa',
};

const RADIOLOGY_PROTOCOLS = [
  {
    code: 'RAD_THORAX',
    labelFr: 'Radiographie du thorax (Face + Profil)',
    labelAr: 'أشعة سينية للصدر',
    category: 'Radiographie standard',
    synonyms: ['radio thorax', 'radiographie pulmonaire', 'téléthorax', 'cliché thoracique'],
    payload: { modality: 'XRAY', bodyRegion: 'Thorax', contrast: false },
  },
  {
    code: 'RAD_LUMBAR',
    labelFr: 'Radiographie du rachis lombaire (Face + Profil)',
    labelAr: 'أشعة سينية للعمود الفقري القطني',
    category: 'Radiographie standard',
    synonyms: ['radio rachis', 'radio dos', 'lumbago', 'colonne lombaire'],
    payload: { modality: 'XRAY', bodyRegion: 'Rachis lombaire', contrast: false },
  },
  {
    code: 'RAD_CERVICAL',
    labelFr: 'Radiographie du rachis cervical (Face + Profil)',
    labelAr: 'أشعة سينية للرقبة',
    category: 'Radiographie standard',
    synonyms: ['radio cou', 'torticolis', 'rachis cervical'],
    payload: { modality: 'XRAY', bodyRegion: 'Rachis cervical', contrast: false },
  },
  {
    code: 'RAD_KNEE',
    labelFr: 'Radiographie du genou (Face + Profil en charge)',
    labelAr: 'أشعة سينية للركبة',
    category: 'Radiographie standard',
    synonyms: ['radio genou', 'gonarthrose', 'fémoro-tibial'],
    payload: { modality: 'XRAY', bodyRegion: 'Genou', contrast: false },
  },
  {
    code: 'RAD_PELVIS',
    labelFr: 'Radiographie du bassin de face et hanche',
    labelAr: 'أشعة سينية للحوض والورك',
    category: 'Radiographie standard',
    synonyms: ['radio bassin', 'coxarthrose', 'hanche'],
    payload: { modality: 'XRAY', bodyRegion: 'Bassin', contrast: false },
  },
  {
    code: 'RAD_ANKLE',
    labelFr: 'Radiographie de la cheville (Face + Profil)',
    labelAr: 'أشعة سينية للكاحل',
    category: 'Radiographie standard',
    synonyms: ['radio cheville', 'entorse', 'malléole'],
    payload: { modality: 'XRAY', bodyRegion: 'Cheville', contrast: false },
  },
  {
    code: 'ECHO_ABDO_PELV',
    labelFr: 'Échographie abdomino-pelvienne',
    labelAr: 'الموجات فوق الصوتية للبطن والحوض',
    category: 'Échographie',
    synonyms: ['écho abdo', 'échographie abdominale', 'foie', 'vésicule', 'reins', 'vessie'],
    payload: {
      modality: 'US',
      bodyRegion: 'Abdomen et pelvis',
      contrast: false,
      patientPrep: 'À jeun depuis 6h, vessie pleine (boire 1L eau 1h avant)',
    },
  },
  {
    code: 'ECHO_RENAL',
    labelFr: 'Échographie rénale et vésico-prostatique',
    labelAr: 'الموجات فوق الصوتية للكلى والمسالك البولية',
    category: 'Échographie',
    synonyms: ['écho rénale', 'reins', 'vessie', 'prostate', 'colique néphrétique'],
    payload: { modality: 'US', bodyRegion: 'Appareil urinaire', contrast: false },
  },
  {
    code: 'ECHO_THYROID',
    labelFr: 'Échographie de la glande thyroïde et aires ganglionnaires',
    labelAr: 'الموجات فوق الصوتية للغدة الدرقية',
    category: 'Échographie',
    synonyms: ['écho thyroïde', 'nodule thyroïdien', 'goitre'],
    payload: { modality: 'US', bodyRegion: 'Cou / Thyroïde', contrast: false },
  },
  {
    code: 'ECHO_PELVIS_GYN',
    labelFr: 'Échographie pelvienne gynécologique',
    labelAr: 'الموجات فوق الصوتية للحوض والرحم',
    category: 'Échographie',
    synonyms: ['écho gynéco', 'utérus', 'ovaires', 'kyste pelvien'],
    payload: { modality: 'US', bodyRegion: 'Pelvis', contrast: false },
  },
  {
    code: 'DOPPLER_TSA',
    labelFr: 'Écho-Doppler des troncs supra-aortiques (TSA)',
    labelAr: 'دوبلر الشرايين السباتية',
    category: 'Écho-Doppler',
    synonyms: ['doppler carotides', 'TSA', 'écho doppler', 'sténose carotidienne'],
    payload: { modality: 'US', bodyRegion: 'Vaisseaux du cou', contrast: false },
  },
  {
    code: 'DOPPLER_VEIN_LE',
    labelFr: 'Écho-Doppler veineux des membres inférieurs (Recherche de TVP)',
    labelAr: 'دوبلر الأوردة للساقين',
    category: 'Écho-Doppler',
    synonyms: ['doppler veineux', 'phlébite', 'TVP', 'thrombose', 'varices'],
    payload: { modality: 'US', bodyRegion: 'Membres inférieurs', contrast: false },
  },
  {
    code: 'CT_BRAIN',
    labelFr: 'TDM cérébrale sans injection de produit de contraste',
    labelAr: 'أشعة مقطعية للمخ بدون صبغة',
    category: 'Scanner (TDM)',
    synonyms: ['scanner cerveau', 'TDM crâne', 'AVC', 'traumatisme crânien', 'céphalées'],
    payload: { modality: 'CT', bodyRegion: 'Cerveau', contrast: false },
  },
  {
    code: 'CT_TAP',
    labelFr: 'TDM Thoraco-Abdomino-Pelvienne (TAP) avec injection IV',
    labelAr: 'أشعة مقطعية للصدر والبطن والحوض مع صبغة',
    category: 'Scanner (TDM)',
    synonyms: ['scanner TAP', "bilan d'extension", 'TDM abdominale'],
    payload: {
      modality: 'CT',
      bodyRegion: 'TAP',
      contrast: true,
      patientPrep: 'Créatininémie récente requise, à jeun 4h',
    },
  },
  {
    code: 'MRI_LUMBAR',
    labelFr: 'IRM du rachis lombo-sacré',
    labelAr: 'رنين مغناطيسي للفقرات القطنية',
    category: 'IRM',
    synonyms: ['IRM lombaire', 'hernie discale', 'sciatique', 'conflit radiculaire'],
    payload: { modality: 'MR', bodyRegion: 'Rachis lombo-sacré', contrast: false },
  },
  {
    code: 'MAMMO_ECHO',
    labelFr: 'Mammographie bilatérale et échographie mammaire complémentaire',
    labelAr: 'الماموجرام والموجات فوق الصوتية للثدي',
    category: 'Sénologie',
    synonyms: ['mammographie', 'dépistage cancer du sein', 'écho mammaire', 'nodule du sein'],
    payload: { modality: 'MG', bodyRegion: 'Seins', contrast: false },
  },
];

async function run() {
  console.log(`\n📷 === SEED RADIOLOGY CATALOG ===`);
  console.log(`⚙️  Dry-run: ${isDryRun ? 'YES (no DB writes)' : 'NO (writing to DB)'}`);

  if (isDryRun) {
    console.log(`Sample item:`, RADIOLOGY_PROTOCOLS[0]);
    console.log(`✅ Dry-run completed successfully.`);
    return;
  }

  const client = new Client(dbConfig);
  await client.connect();
  console.log(`🔌 Connected to database ${dbConfig.database} on ${dbConfig.host}:${dbConfig.port}`);

  let insertedCount = 0;
  let updatedCount = 0;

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

  try {
    await client.query('BEGIN');

    for (const item of RADIOLOGY_PROTOCOLS) {
      const searchText = [item.labelFr, ...(item.synonyms || []), item.code].join(' ');
      const res = await client.query(upsertQuery, [
        'RADIOLOGY_PROTOCOL',
        item.code,
        'LOCAL',
        item.labelFr,
        item.labelAr,
        JSON.stringify(item.synonyms),
        JSON.stringify(item.payload),
        item.category,
        'ACTIVE',
        true,
        searchText,
      ]);

      if (res.rows[0]?.is_insert) {
        insertedCount++;
      } else {
        updatedCount++;
      }
    }

    await client.query('COMMIT');
    console.log(`✨ Upsert complete: ${insertedCount} inserted, ${updatedCount} updated.`);

    const countRes = await client.query(
      `SELECT count(*) FROM medical_catalog WHERE type = 'RADIOLOGY_PROTOCOL'`
    );
    console.log(`📊 Total RADIOLOGY_PROTOCOL in catalog: ${countRes.rows[0].count}`);
  } catch (err) {
    await client.query('ROLLBACK');
    console.error('❌ Error during seeding:', err);
    process.exit(1);
  } finally {
    await client.end();
  }
}

run();
