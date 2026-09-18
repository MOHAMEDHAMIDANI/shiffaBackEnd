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

const LETTER_TEMPLATES = [
  {
    code: 'CERT_SPORT',
    labelFr: "Certificat d'aptitude physique et sportive",
    labelAr: 'شهادة اللياقة البدنية والرياضية',
    category: 'aptitude',
    synonyms: ['certificat sport', 'aptitude physique', 'licence sportive', 'football', 'course'],
    payload: {
      category: 'aptitude',
      body: "Je soussigné, Docteur {{doctorName}}, certifie avoir examiné ce jour le/la patient(e) {{patientName}}, né(e) le {{patientDob}}, et n'avoir constaté à ce jour aucun signe clinique apparent contre-indiquant la pratique de : {{sportName}} en compétition et loisir.\n\nCertificat établi à la demande de l'intéressé(e) et remis en mains propres pour servir et valoir ce que de droit.",
      placeholders: ['doctorName', 'patientName', 'patientDob', 'sportName', 'visitDate'],
    },
  },
  {
    code: 'CERT_ARRET',
    labelFr: "Certificat médical d'arrêt de travail",
    labelAr: 'شهادة توقف عن العمل / عطلة مرضية',
    category: 'arret_travail',
    synonyms: ['arrêt de travail', 'congé maladie', 'arret maladie', 'inaptitude temporaire'],
    payload: {
      category: 'arret_travail',
      body: 'Je soussigné, Docteur {{doctorName}}, certifie avoir examiné ce jour le/la patient(e) {{patientName}}, né(e) le {{patientDob}}.\n\nSon état de santé nécessite un arrêt de travail d’une durée de {{daysCount}} jours, soit du {{startDate}} au {{endDate}} inclus, sauf complication.\n\nSorties autorisées : {{authorizedOutings}}.',
      placeholders: [
        'doctorName',
        'patientName',
        'patientDob',
        'daysCount',
        'startDate',
        'endDate',
        'authorizedOutings',
      ],
    },
  },
  {
    code: 'CERT_BONNE_SANTE',
    labelFr: 'Certificat de bonne santé apparente',
    labelAr: 'شهادة طبية عامة تثبت خلو من الأمراض المعدية',
    category: 'certificat',
    synonyms: ['bonne santé', 'certificat médical', 'embauche', 'dossier administratif'],
    payload: {
      category: 'certificat',
      body: "Je soussigné, Docteur {{doctorName}}, certifie avoir examiné ce jour le/la nommé(e) {{patientName}}, né(e) le {{patientDob}}.\n\nL'examen clinique de ce jour ne met en évidence aucun signe d'affection évolutive ou contagieuse cliniquement décelable.\n\nCertificat délivré à la demande de l'intéressé(e) pour servir et valoir ce que de droit.",
      placeholders: ['doctorName', 'patientName', 'patientDob', 'visitDate'],
    },
  },
  {
    code: 'LETTER_REFERRAL',
    labelFr: "Lettre d'orientation / Demande d'avis spécialisé",
    labelAr: 'رسالة توجيه إلى طبيب مختص',
    category: 'orientation',
    synonyms: ['lettre confrère', 'orientation spécialiste', "demande d'avis", 'adressage'],
    payload: {
      category: 'orientation',
      body: 'Cher(ère) Confrère,\n\nJe vous adresse en consultation le/la patient(e) {{patientName}}, né(e) le {{patientDob}}, pour un avis spécialisé concernant : {{reasonForReferral}}.\n\nAntécédents notables : {{patientHistory}}.\nTraitements en cours : {{currentMedications}}.\n\nDonnées cliniques récentes :\n{{clinicalFindings}}\n\nJe vous remercie vivement pour votre collaboration et votre prise en charge attentive.\n\nBien confraternellement,\nDr {{doctorName}}',
      placeholders: [
        'doctorName',
        'patientName',
        'patientDob',
        'reasonForReferral',
        'patientHistory',
        'currentMedications',
        'clinicalFindings',
      ],
    },
  },
  {
    code: 'CERT_ACCIDENT',
    labelFr: 'Certificat médical descriptif de lésions / Coups et blessures',
    labelAr: 'شهادة طبية وصفية للإصابات والجروح',
    category: 'certificat',
    synonyms: ['coups et blessures', 'accident', 'lésions corporelles', 'certificat médicolégal', 'ITT'],
    payload: {
      category: 'certificat',
      body: "Je soussigné, Docteur {{doctorName}}, certifie avoir examiné ce jour à {{consultationTime}} le/la patient(e) {{patientName}}, né(e) le {{patientDob}}.\n\nL'intéressé(e) déclare avoir été victime de {{incidentType}} le {{incidentDate}}.\n\nConstatations médicales objectives :\n{{lesionDescription}}\n\nSous réserve de complications ultérieures, ces lésions justifient une incapacité totale de travail (ITT) personnelle d'une durée prévisible de {{ittDays}} jours.",
      placeholders: [
        'doctorName',
        'patientName',
        'patientDob',
        'consultationTime',
        'incidentType',
        'incidentDate',
        'lesionDescription',
        'ittDays',
      ],
    },
  },
];

async function run() {
  console.log(`\n✉️  === SEED LETTER TEMPLATES CATALOG ===`);
  console.log(`⚙️  Dry-run: ${isDryRun ? 'YES (no DB writes)' : 'NO (writing to DB)'}`);

  if (isDryRun) {
    console.log(`Sample item:`, LETTER_TEMPLATES[0]);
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

    for (const item of LETTER_TEMPLATES) {
      const searchText = [item.labelFr, ...(item.synonyms || []), item.code].join(' ');
      const res = await client.query(upsertQuery, [
        'LETTER_TEMPLATE',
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
      `SELECT count(*) FROM medical_catalog WHERE type = 'LETTER_TEMPLATE'`
    );
    console.log(`📊 Total LETTER_TEMPLATE in catalog: ${countRes.rows[0].count}`);
  } catch (err) {
    await client.query('ROLLBACK');
    console.error('❌ Error during seeding:', err);
    process.exit(1);
  } finally {
    await client.end();
  }
}

run();
