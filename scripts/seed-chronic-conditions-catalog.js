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

const CHRONIC_CONDITIONS = [
  {
    code: 'CHRONIC_DM2',
    labelFr: 'Diabète de type 2',
    labelAr: 'داء السكري من النوع الثاني',
    category: 'Endocrinologie / Métabolisme',
    synonyms: ['diabète', 'type 2', 'DNID', 'glycémie', 'sucre'],
    payload: {
      icd10: 'E11.9',
      followUpIntervalDays: 90,
      monitoringPanels: ['GLYC_HBA1C', 'RENAL', 'LIPID'],
    },
  },
  {
    code: 'CHRONIC_DM1',
    labelFr: 'Diabète de type 1',
    labelAr: 'داء السكري من النوع الأول',
    category: 'Endocrinologie / Métabolisme',
    synonyms: ['diabète', 'type 1', 'DID', 'insuline'],
    payload: {
      icd10: 'E10.9',
      followUpIntervalDays: 60,
      monitoringPanels: ['GLYC_HBA1C', 'RENAL'],
    },
  },
  {
    code: 'CHRONIC_HTA',
    labelFr: 'Hypertension artérielle permanente (HTA)',
    labelAr: 'ارتفاع ضغط الدم المزمن',
    category: 'Cardiologie',
    synonyms: ['HTA', 'hypertension', 'tension artérielle', 'cardio'],
    payload: {
      icd10: 'I10',
      followUpIntervalDays: 90,
      monitoringPanels: ['IONO', 'RENAL', 'LIPID'],
    },
  },
  {
    code: 'CHRONIC_ASTHMA',
    labelFr: 'Asthme persistant',
    labelAr: 'الربو المزمن المستمر',
    category: 'Pneumologie',
    synonyms: ['asthme', 'gêne respiratoire', 'bronchospasme'],
    payload: {
      icd10: 'J45.9',
      followUpIntervalDays: 90,
      monitoringPanels: ['CBC'],
    },
  },
  {
    code: 'CHRONIC_BPCO',
    labelFr: 'Bronchopneumopathie chronique obstructive (BPCO)',
    labelAr: 'مرض الانسداد الرئوي المزمن',
    category: 'Pneumologie',
    synonyms: ['BPCO', 'bronchite chronique', 'emphysème'],
    payload: {
      icd10: 'J44.9',
      followUpIntervalDays: 90,
      monitoringPanels: ['CBC'],
    },
  },
  {
    code: 'CHRONIC_HEART_FAIL',
    labelFr: 'Insuffisance cardiaque chronique',
    labelAr: 'قصور القلب المزمن',
    category: 'Cardiologie',
    synonyms: ['insuffisance cardiaque', 'décompensation cardiaque'],
    payload: {
      icd10: 'I50.9',
      followUpIntervalDays: 60,
      monitoringPanels: ['IONO', 'RENAL'],
    },
  },
  {
    code: 'CHRONIC_CKD',
    labelFr: 'Maladie rénale chronique (IRC)',
    labelAr: 'القصور الكلوي المزمن',
    category: 'Néphrologie',
    synonyms: ['IRC', 'rein', 'clairance créatinine', 'insuffisance rénale'],
    payload: {
      icd10: 'N18.9',
      followUpIntervalDays: 60,
      monitoringPanels: ['RENAL', 'IONO', 'CBC', 'URIC_ACID'],
    },
  },
  {
    code: 'CHRONIC_HYPOTHYROID',
    labelFr: 'Hypothyroïdie chronique substituée',
    labelAr: 'قصور الغدة الدرقية المزمن',
    category: 'Endocrinologie / Métabolisme',
    synonyms: ['hypothyroïdie', 'Lévothyrox', 'TSH', 'thyroïde'],
    payload: {
      icd10: 'E03.9',
      followUpIntervalDays: 180,
      monitoringPanels: ['THYROID', 'LIPID'],
    },
  },
  {
    code: 'CHRONIC_ARTHRITIS',
    labelFr: 'Polyarthrite rhumatoïde',
    labelAr: 'التهاب المفاصل الروماتويدي المزمن',
    category: 'Rhumatologie',
    synonyms: ['polyarthrite', 'PR', 'rhumatisme inflammatoire'],
    payload: {
      icd10: 'M06.9',
      followUpIntervalDays: 90,
      monitoringPanels: ['INFLAM', 'CBC', 'HEPATIC', 'RENAL'],
    },
  },
  {
    code: 'CHRONIC_DYSLIPID',
    labelFr: 'Dyslipidémie sévère',
    labelAr: 'خلل شحميات الدم الحاد',
    category: 'Endocrinologie / Métabolisme',
    synonyms: ['cholestérol', 'hypercholestérolémie', 'triglycérides', 'statine'],
    payload: {
      icd10: 'E78.2',
      followUpIntervalDays: 180,
      monitoringPanels: ['LIPID', 'HEPATIC'],
    },
  },
  {
    code: 'CHRONIC_EPILEPSY',
    labelFr: 'Épilepsie sous traitement au long cours',
    labelAr: 'الصرع المزمن',
    category: 'Neurologie',
    synonyms: ['épilepsie', 'antiépileptique', 'convulsions'],
    payload: {
      icd10: 'G40.9',
      followUpIntervalDays: 180,
      monitoringPanels: ['HEPATIC', 'CBC', 'RENAL'],
    },
  },
];

async function run() {
  console.log(`\n🏥 === SEED CHRONIC CONDITIONS CATALOG ===`);
  console.log(`⚙️  Dry-run: ${isDryRun ? 'YES (no DB writes)' : 'NO (writing to DB)'}`);

  if (isDryRun) {
    console.log(`Sample item:`, CHRONIC_CONDITIONS[0]);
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

    for (const item of CHRONIC_CONDITIONS) {
      const searchText = [item.labelFr, ...(item.synonyms || []), item.code].join(' ');
      const res = await client.query(upsertQuery, [
        'CHRONIC_CONDITION',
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
      `SELECT count(*) FROM medical_catalog WHERE type = 'CHRONIC_CONDITION'`
    );
    console.log(`📊 Total CHRONIC_CONDITION in catalog: ${countRes.rows[0].count}`);
  } catch (err) {
    await client.query('ROLLBACK');
    console.error('❌ Error during seeding:', err);
    process.exit(1);
  } finally {
    await client.end();
  }
}

run();
