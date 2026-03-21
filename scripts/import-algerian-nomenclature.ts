/**
 * IMPORT Algerian National Nomenclature (Feb 2026)
 *
 * Usage:
 *   npx ts-node -r tsconfig-paths/register scripts/import-algerian-nomenclature.ts
 */
import { DataSource } from 'typeorm';
import { MedicationCatalogEntity } from '../src/medication_catalog/entity/medication_catalog.entity';
import * as dotenv from 'dotenv';
import * as fs from 'fs';
import * as path from 'path';
import * as csv from 'csv-parser';
import * as readline from 'readline';

console.log('--- SCRIPT STARTING ---');
dotenv.config();

const FILES = [
  {
    path: path.resolve(__dirname, '../docs/NOMENCLATURE-VERSION-FEVRIER-2026- 1(Nomenclature Février 2026).csv'),
    status: 'ACTIVE',
  },
  {
    path: path.resolve(__dirname, '../docs/NOMENCLATURE-VERSION-FEVRIER-2026- 1(Non Renouvelés ).csv'),
    status: 'NON_RENOUVELE',
  },
  {
    path: path.resolve(__dirname, '../docs/NOMENCLATURE-VERSION-FEVRIER-2026- 1(Retraits).csv'),
    status: 'RETRAIT',
  },
];

// DataSource for medicationDB (global catalog)
const medicationDB = new DataSource({
  type: 'postgres',
  host: process.env.GLOBAL_DB_HOST,
  port: parseInt(process.env.GLOBAL_DB_PORT || '5433', 10),
  username: process.env.GLOBAL_DB_USERNAME,
  password: process.env.GLOBAL_DB_PASSWORD,
  database: process.env.GLOBAL_DB_NAME,
  entities: [MedicationCatalogEntity],
  synchronize: true, // Enable for schema updates
  logging: false,
});

async function processFile(filePath: string, status: string): Promise<any[]> {
  return new Promise((resolve, reject) => {
    const results: any[] = [];
    const fileStream = fs.createReadStream(filePath);
    const rl = readline.createInterface({
      input: fileStream,
      crlfDelay: Infinity,
    });

    let lineCount = 0;
    let headerSent = false;
    let csvData = '';

    rl.on('line', (line) => {
      lineCount++;
      if (lineCount > 13) {
        // Collect data lines starting from line 14 (headers)
        csvData += line + '\n';
      }
    });

    rl.on('close', () => {
      // Parse the collected CSV data
      const stream = require('stream');
      const bufferStream = new stream.PassThrough();
      bufferStream.end(csvData);

      bufferStream
        .pipe(csv({ separator: ';' }))
        .on('data', (data) => {
          results.push({
            dci: data['DENOMINATION COMMUNE INTERNATIONALE'],
            nom_de_marque: data['NOM DE MARQUE'],
            forme: data['FORME'],
            dosage: data['DOSAGE'],
            conditionnement: data['CONDITIONNEMENT'],
            laboratoire: data["LABORATOIRE DETENTEUR DE L'AMM"],
            pays: data["PAYS DU LABORATOIRE DETENTEUR DE L'AMM"],
            liste_toxico: data['LISTE'],
            status: status,
            isActive: true,
          });
        })
        .on('end', () => resolve(results))
        .on('error', reject);
    });

    rl.on('error', reject);
  });
}

async function run() {
  console.log('🚀 Starting Algerian Nomenclature Import...');
  try {
    console.log('💉 Initializing Database Connection...');
    await medicationDB.initialize();
    console.log('✅ Database Connected.');
    
    const repo = medicationDB.getRepository(MedicationCatalogEntity);

    console.log('🧹 Clearing medication_catalog table...');
    await repo.clear();
    console.log('✅ Table Cleared.');

    let totalCount = 0;
    for (const fileObj of FILES) {
      console.log(`\n📄 Processing file: ${path.basename(fileObj.path)} (${fileObj.status})...`);
      if (!fs.existsSync(fileObj.path)) {
        console.warn(`⚠️ File not found: ${fileObj.path}. Skipping.`);
        continue;
      }

      console.log(`📖 Reading and parsing lines...`);
      const medications = await processFile(fileObj.path, fileObj.status);
      console.log(`📦 Found ${medications.length} items. Saving to database...`);
      
      const batchSize = 250; // Smaller batches for safety
      for (let i = 0; i < medications.length; i += batchSize) {
        const batch = medications.slice(i, i + batchSize);
        await repo.save(batch);
        process.stdout.write(`.`);
      }
      
      totalCount += medications.length;
      console.log(`\n✅ Finished ${fileObj.status}`);
    }

    console.log(`\n✨ IMPORT COMPLETE. Total records: ${totalCount}`);
  } catch (err) {
    console.error('❌ Error during import:', err);
  } finally {
    if (medicationDB.isInitialized) {
      await medicationDB.destroy();
      console.log('🛑 Database connection closed.');
    }
  }
}

run().catch((err) => {
  console.error('❌ Import failed:', err);
  process.exit(1);
});
