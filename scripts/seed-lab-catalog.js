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

const LAB_PANELS = [
  {
    code: 'CBC',
    labelFr: 'Numération Formule Sanguine (NFS / FNS)',
    labelAr: 'تعداد الدم الكامل',
    category: 'Hématologie',
    synonyms: ['NFS', 'FNS', 'hémogramme', 'plaquettes', 'globules blancs', 'hémoglobine'],
    payload: {
      tests: [
        { name: 'Hémoglobine' },
        { name: 'Hématocrite' },
        { name: 'Leucocytes' },
        { name: 'Plaquettes' },
        { name: 'Formule leucocytaire' },
      ],
      fasting: false,
      specimen: 'Sang total (EDTA)',
      defaultPriority: 'ROUTINE',
    },
  },
  {
    code: 'GLYC_HBA1C',
    labelFr: 'Bilan glycémique (Glycémie à jeun + HbA1c)',
    labelAr: 'فحص السكر التراكمي والسكر الصائم',
    category: 'Biochimie',
    synonyms: ['glycémie', 'sucre', 'hba1c', 'hémoglobine glyquée', 'diabète'],
    payload: {
      tests: [{ name: 'Glycémie à jeun' }, { name: 'HbA1c' }],
      fasting: true,
      specimen: 'Sérum / Sang total',
      defaultPriority: 'ROUTINE',
    },
  },
  {
    code: 'RENAL',
    labelFr: 'Bilan rénal (Urée, Créatinine, DFG)',
    labelAr: 'وظائف الكلى',
    category: 'Biochimie',
    synonyms: ['créatinine', 'urée', 'clairance', 'DFG', 'rein'],
    payload: {
      tests: [
        { name: 'Urée sanguine' },
        { name: 'Créatininémie' },
        { name: 'Débit de filtration glomérulaire (DFG)' },
      ],
      fasting: false,
      specimen: 'Sérum',
      defaultPriority: 'ROUTINE',
    },
  },
  {
    code: 'LIPID',
    labelFr: 'Bilan lipidique (Cholestérol total, HDL, LDL, Triglycérides)',
    labelAr: 'فحص الدهون والكولسترول',
    category: 'Biochimie',
    synonyms: ['cholestérol', 'triglycérides', 'HDL', 'LDL', 'lipides'],
    payload: {
      tests: [
        { name: 'Cholestérol total' },
        { name: 'HDL cholestérol' },
        { name: 'LDL cholestérol' },
        { name: 'Triglycérides' },
      ],
      fasting: true,
      specimen: 'Sérum',
      defaultPriority: 'ROUTINE',
    },
  },
  {
    code: 'HEPATIC',
    labelFr: 'Bilan hépatique complet (ASAT, ALAT, GGT, PAL, Bilirubine)',
    labelAr: 'وظائف الكبد',
    category: 'Biochimie',
    synonyms: ['foie', 'transaminases', 'ASAT', 'ALAT', 'SGOT', 'SGPT', 'bilirubine', 'gamma-GT'],
    payload: {
      tests: [
        { name: 'ASAT (TGO)' },
        { name: 'ALAT (TGP)' },
        { name: 'Gamma-GT' },
        { name: 'Phosphatases alcalines (PAL)' },
        { name: 'Bilirubine totale et directe' },
      ],
      fasting: false,
      specimen: 'Sérum',
      defaultPriority: 'ROUTINE',
    },
  },
  {
    code: 'INFLAM',
    labelFr: 'Bilan inflammatoire (CRP quantitative + VS)',
    labelAr: 'فحص الالتهاب',
    category: 'Immunologie',
    synonyms: ['CRP', 'VS', 'vitesse de sédimentation', 'inflammation', 'protéine C réactive'],
    payload: {
      tests: [
        { name: 'Protéine C-Réactive (CRP)' },
        { name: 'Vitesse de sédimentation (VS)' },
      ],
      fasting: false,
      specimen: 'Sérum / Sang citraté',
      defaultPriority: 'ROUTINE',
    },
  },
  {
    code: 'THYROID',
    labelFr: 'Bilan thyroïdien (TSH ultra-sensible, T4L)',
    labelAr: 'فحص الغدة الدرقية',
    category: 'Hormonologie',
    synonyms: ['TSH', 'T4L', 'thyroïde', 'FT4'],
    payload: {
      tests: [{ name: 'TSH ultra-sensible' }, { name: 'T4 libre (FT4)' }],
      fasting: false,
      specimen: 'Sérum',
      defaultPriority: 'ROUTINE',
    },
  },
  {
    code: 'IRON',
    labelFr: 'Bilan martial (Ferritine, Fer sérique, CST)',
    labelAr: 'فحص مخزون الحديد',
    category: 'Biochimie',
    synonyms: ['fer', 'ferritine', 'sidérémie', 'anémie', 'transferrine'],
    payload: {
      tests: [
        { name: 'Ferritine' },
        { name: 'Fer sérique' },
        { name: 'Coefficient de saturation de la transferrine (CST)' },
      ],
      fasting: true,
      specimen: 'Sérum',
      defaultPriority: 'ROUTINE',
    },
  },
  {
    code: 'IONO',
    labelFr: 'Ionogramme sanguin (Na+, K+, Cl-, Ca2+)',
    labelAr: 'أملاح الدم',
    category: 'Biochimie',
    synonyms: ['ionogramme', 'potassium', 'sodium', 'chlore', 'calcium'],
    payload: {
      tests: [
        { name: 'Sodium (Na+)' },
        { name: 'Potassium (K+)' },
        { name: 'Chlore (Cl-)' },
        { name: 'Calcium sérique' },
      ],
      fasting: false,
      specimen: 'Sérum hépariné',
      defaultPriority: 'ROUTINE',
    },
  },
  {
    code: 'COAG',
    labelFr: "Bilan d'hémostase / Coagulation (TP, INR, TCA)",
    labelAr: 'تخثر الدم',
    category: 'Hématologie',
    synonyms: ['TP', 'INR', 'TCA', 'coagulation', 'hémostase', 'Sintrom'],
    payload: {
      tests: [
        { name: 'Taux de Prothrombine (TP)' },
        { name: 'INR' },
        { name: 'Temps de Céphaline Activée (TCA)' },
      ],
      fasting: false,
      specimen: 'Sang citraté',
      defaultPriority: 'ROUTINE',
    },
  },
  {
    code: 'ECBU',
    labelFr: 'Examen Cyto-Bactériologique des Urines (ECBU + Antibiogramme)',
    labelAr: 'مزرعة البول',
    category: 'Microbiologie',
    synonyms: ['ECBU', "analyse d'urine", 'antibiogramme', 'infection urinaire'],
    payload: {
      tests: [
        { name: 'Examen direct (leucocytes, hématies)' },
        { name: 'Culture bactérienne' },
        { name: 'Antibiogramme si culture positive' },
      ],
      fasting: false,
      specimen: 'Urine du matin (milieu de jet)',
      defaultPriority: 'ROUTINE',
    },
  },
  {
    code: 'VIT_D',
    labelFr: 'Dosage de la 25-OH-Vitamine D3',
    labelAr: 'فيتامين د',
    category: 'Biochimie',
    synonyms: ['vitamine D', '25-OH', 'calciférol'],
    payload: {
      tests: [{ name: '25-Hydroxyvitamine D totale' }],
      fasting: false,
      specimen: 'Sérum',
      defaultPriority: 'ROUTINE',
    },
  },
  {
    code: 'URIC_ACID',
    labelFr: 'Uricémie (Acide urique sanguin)',
    labelAr: 'حمض اليوريك / النقرس',
    category: 'Biochimie',
    synonyms: ['acide urique', 'goutte', 'uricémie'],
    payload: {
      tests: [{ name: 'Acide urique sérique' }],
      fasting: false,
      specimen: 'Sérum',
      defaultPriority: 'ROUTINE',
    },
  },
  {
    code: 'SERO_VIRAL',
    labelFr: 'Sérologies hépatites et VIH (Ag HBs, Ac Anti-VHC, VIH 1/2)',
    labelAr: 'الفحوصات الفيروسية',
    category: 'Sérologie',
    synonyms: ['VIH', 'hépatite B', 'hépatite C', 'sérologie', 'dépistage'],
    payload: {
      tests: [
        { name: 'Sérologie VIH 1 et 2' },
        { name: 'Antigène HBs' },
        { name: 'Anticorps anti-VHC' },
      ],
      fasting: false,
      specimen: 'Sérum',
      defaultPriority: 'ROUTINE',
    },
  },
  {
    code: 'BHCG',
    labelFr: 'Bêta-HCG plasmatique quantitative',
    labelAr: 'فحص هرمون الحمل في الدم',
    category: 'Hormonologie',
    synonyms: ['bêta HCG', 'test de grossesse sanguin', 'HCG', 'grossesse'],
    payload: {
      tests: [{ name: 'b-HCG plasmatique' }],
      fasting: false,
      specimen: 'Sérum',
      defaultPriority: 'URGENT',
    },
  },
];

async function run() {
  console.log(`\n🧪 === SEED LAB CATALOG ===`);
  console.log(`⚙️  Dry-run: ${isDryRun ? 'YES (no DB writes)' : 'NO (writing to DB)'}`);

  if (isDryRun) {
    console.log(`Sample item:`, LAB_PANELS[0]);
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

    for (const item of LAB_PANELS) {
      const searchText = [item.labelFr, ...(item.synonyms || []), item.code].join(' ');
      const res = await client.query(upsertQuery, [
        'LAB_PANEL',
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
      `SELECT count(*) FROM medical_catalog WHERE type = 'LAB_PANEL'`
    );
    console.log(`📊 Total LAB_PANEL in catalog: ${countRes.rows[0].count}`);
  } catch (err) {
    await client.query('ROLLBACK');
    console.error('❌ Error during seeding:', err);
    process.exit(1);
  } finally {
    await client.end();
  }
}

run();
