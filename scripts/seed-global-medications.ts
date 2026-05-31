/**
 * SEED Global Medication Catalog (medicationDB)
 *
 * Usage:
 *   cd shiffa
 *   npx ts-node -r tsconfig-paths/register scripts/seed-global-medications.ts
 */
import { DataSource } from 'typeorm';
import { MedicationCatalogEntity } from '../src/medication_catalog/entity/medication_catalog.entity';
import * as dotenv from 'dotenv';
import * as fs from 'fs';
import * as path from 'path';
dotenv.config();

// Load ALD classification JSON
const aldJsonPath = path.resolve(__dirname, '../docs/ald_classification.json');
const aldData = JSON.parse(fs.readFileSync(aldJsonPath, 'utf8'));

// Deduplicate by name_fr, keeping the entry with:
// 1. Highest confidence
// 2. Shortest/cleanest DCI
// 3. Simpler DCI if tied
function getDedupedMedications(data: any[]): any[] {
  // Group by name_fr
  const groups = new Map<string, any[]>();
  for (const item of data) {
    const nameFr =
      item.translations?.name_fr || item.dci || item.matched_atc_name || '';
    if (!groups.has(nameFr)) groups.set(nameFr, []);
    groups.get(nameFr)!.push(item);
  }

  // Deduplicate
  const deduped: any[] = [];
  for (const [nameFr, items] of groups.entries()) {
    // Sort by confidence DESC, DCI length ASC, DCI alphabetical
    items.sort((a, b) => {
      const confA = typeof a.confidence === 'number' ? a.confidence : 0;
      const confB = typeof b.confidence === 'number' ? b.confidence : 0;
      if (confA !== confB) return confB - confA;
      const dciA = (a.dci || '').replace(/[^A-Za-z0-9]/g, '').toLowerCase();
      const dciB = (b.dci || '').replace(/[^A-Za-z0-9]/g, '').toLowerCase();
      if (dciA.length !== dciB.length) return dciA.length - dciB.length;
      return dciA.localeCompare(dciB);
    });
    deduped.push(items[0]);
  }
  return deduped;
}

const dedupedMedications = getDedupedMedications(aldData);

const medications = dedupedMedications.map((item: any) => ({
  name: item.translations?.name_fr || item.dci || item.matched_atc_name,
  nameAr: item.translations?.name_ar || null,
  genericName: item.dci || null,
  dciName: item.translations?.name_fr || item.dci || null,
  dciNameAr: item.translations?.name_ar || null,
  dosageForms: [],
  primaryDosageForm: null,
  strengths: [],
  primaryStrength: null,
  manufacturer: null,
  description: null,
  therapeuticClass: null,
  atcCode: item.atc_code || null,
  nomenclatureCode: null,
  ppaPrice: null,
  tarifReference: null,
  isReimbursable: false,
  reimbursementRate: 0,
  isLocallyManufactured: false,
  isPsychotropic: false,
  minAge: null,
  isContraindicatedPregnancy: false,
  defaultRoute: null,
  defaultPosology: null,
  defaultUnit: null,
  ald: !!item.ald,
  ald_reason: item.ald_reason || null,
  isActive: item.status === 'matched' && item.source_status === 'active',
}));

// DataSource for medicationDB (global catalog now merged into primary DB)
const medicationDB = new DataSource({
  type: 'postgres',
  host: process.env.DB_HOST,
  port: parseInt(process.env.DB_PORT || '5432', 10),
  username: process.env.DB_USERNAME,
  password: process.env.DB_PASSWORD,
  database: process.env.DB_NAME,
  entities: [MedicationCatalogEntity],
  synchronize: false,
  logging: true,
});

async function seed() {
  await medicationDB.initialize();
  const repo = medicationDB.getRepository(MedicationCatalogEntity);
  console.log('🧹 Clearing medication_catalog table (with CASCADE)...');
  await medicationDB.query('TRUNCATE TABLE "medication_catalog" RESTART IDENTITY CASCADE');
  console.log(`🌱 Inserting ${medications.length} medications...`);
  await repo.save(medications);
  console.log('✅ Done!');
  await medicationDB.destroy();
}

seed().catch((err) => {
  console.error(err);
  process.exit(1);
});
