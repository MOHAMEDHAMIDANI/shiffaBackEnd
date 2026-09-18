const { Client } = require('pg');
const fs = require('fs');
const path = require('path');
const csv = require('csv-parser');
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

const csvFilePath = path.resolve(__dirname, '../docs/cim10-fr-300.csv');

async function parseCsv(filePath) {
  return new Promise((resolve, reject) => {
    const rows = [];
    fs.createReadStream(filePath)
      .pipe(csv({ mapHeaders: ({ header }) => header.trim() }))
      .on('data', (row) => {
        if (row.code && row.labelFr) {
          rows.push({
            code: row.code.trim(),
            labelFr: row.labelFr.trim(),
            labelAr: row.labelAr ? row.labelAr.trim() : null,
            category: row.category ? row.category.trim() : 'Général',
            synonyms: row.synonyms
              ? row.synonyms
                  .split(';')
                  .map((s) => s.trim())
                  .filter(Boolean)
              : [],
          });
        }
      })
      .on('end', () => resolve(rows))
      .on('error', reject);
  });
}

async function run() {
  console.log(`\n🩺 === SEED DIAGNOSIS CATALOG (ICD-10) ===`);
  console.log(`⚙️  Dry-run: ${isDryRun ? 'YES (no DB writes)' : 'NO (writing to DB)'}`);
  console.log(`📁 File: ${csvFilePath}`);

  if (!fs.existsSync(csvFilePath)) {
    console.error(`❌ CSV file not found at: ${csvFilePath}`);
    process.exit(1);
  }

  const items = await parseCsv(csvFilePath);
  console.log(`📋 Parsed ${items.length} diagnosis items from CSV.`);

  if (isDryRun) {
    console.log(`Sample item:`, items[0]);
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
      category = EXCLUDED.category,
      search_text = EXCLUDED.search_text,
      "updatedAt" = now()
    RETURNING (xmax = 0) AS is_insert;
  `;

  try {
    await client.query('BEGIN');

    for (const item of items) {
      const searchText = [item.labelFr, ...item.synonyms, item.code].join(' ');
      const res = await client.query(upsertQuery, [
        'DIAGNOSIS',
        item.code,
        'ICD10',
        item.labelFr,
        item.labelAr,
        JSON.stringify(item.synonyms),
        JSON.stringify({}),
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
      `SELECT count(*) FROM medical_catalog WHERE type = 'DIAGNOSIS'`
    );
    console.log(`📊 Total DIAGNOSIS in catalog: ${countRes.rows[0].count}`);
  } catch (err) {
    await client.query('ROLLBACK');
    console.error('❌ Error during seeding:', err);
    process.exit(1);
  } finally {
    await client.end();
  }
}

run();
