const { DataSource, EntitySchema } = require('typeorm');
const dotenv = require('dotenv');
const fs = require('fs');
const path = require('path');
const csv = require('csv-parser');
const readline = require('readline');

// We'll use a direct schema definition in TypeORM to avoid importing the TS entity
const MedicationCatalogSchema = new EntitySchema({
  name: 'MedicationCatalogEntity',
  target: 'MedicationCatalogEntity',
  tableName: 'medication_catalog',
  columns: {
    id: { primary: true, type: 'uuid', generated: 'uuid' },
    dci: { type: 'text', nullable: true },
    nom_de_marque: { type: 'text', nullable: true },
    forme: { type: 'text', nullable: true },
    dosage: { type: 'text', nullable: true },
    conditionnement: { type: 'text', nullable: true },
    laboratoire: { type: 'text', nullable: true },
    pays: { type: 'text', nullable: true },
    liste_toxico: { type: 'text', nullable: true },
    status: { type: 'varchar', length: 50, default: 'ACTIVE' },
    isActive: { type: 'boolean', default: true },
    createdAt: { type: 'timestamptz', createDate: true },
    updatedAt: { type: 'timestamptz', updateDate: true }
  }
});

dotenv.config();

const docsDir = path.resolve(__dirname, '../docs');
const allDocs = fs.readdirSync(docsDir);

function findFile(keyword) {
  const found = allDocs.find(f => f.includes(keyword) && f.endsWith('.csv'));
  if (!found) return null;
  return path.join(docsDir, found);
}

const FILES = [
  {
    path: findFile('Nomenclature F'),
    status: 'ACTIVE',
  },
  {
    path: findFile('Non Renouveau'), // Try partial match
    status: 'NON_RENOUVELE',
  },
  {
    path: findFile('Retraits'),
    status: 'RETRAIT',
  },
];

// Fallback to explicit names if findFile fails or for common variants
if (!FILES[1].path) FILES[1].path = findFile('Non Renouvel');

const medicationDB = new DataSource({
  type: 'postgres',
  host: process.env.GLOBAL_DB_HOST || '127.0.0.1',
  port: parseInt(process.env.GLOBAL_DB_PORT || '5433', 10),
  username: process.env.GLOBAL_DB_USERNAME,
  password: process.env.GLOBAL_DB_PASSWORD,
  database: process.env.GLOBAL_DB_NAME,
  entities: [MedicationCatalogSchema],
  synchronize: true,
  logging: false,
});

async function processFile(filePath, status) {
  return new Promise((resolve, reject) => {
    const results = [];
    const fileStream = fs.createReadStream(filePath);
    const rl = readline.createInterface({
      input: fileStream,
      crlfDelay: Infinity,
    });

    let lineCount = 0;
    let csvData = '';

    rl.on('line', (line) => {
      lineCount++;
      if (lineCount > 13) {
        csvData += line + '\n';
      }
    });

    rl.on('close', () => {
      const { Readable } = require('stream');
      const stream = Readable.from([csvData]);
      let headersLogged = false;

      stream
        .pipe(csv({ 
          separator: ',', // Changed from semi-colon to comma based on logs
          mapHeaders: ({ header }) => header.trim()
        }))
        .on('data', (data) => {
          if (!headersLogged) {
            console.log(`📋 Headers detected: ${Object.keys(data).join('|')}`);
            headersLogged = true;
          }
          results.push({
            dci: data['DENOMINATION COMMUNE INTERNATIONALE'],
            nom_de_marque: data['NOM DE MARQUE'],
            forme: data['FORME'],
            dosage: data['DOSAGE'],
            conditionnement: data['CONDITIONNEMENT'],
            laboratoire: data["LABORATOIRES DETENTEUR DE LA DECISION D'ENREGISTREMENT"],
            pays: data["PAYS DU LABORATOIRE DETENTEUR DE LA DECISION D'ENREGISTREMENT"],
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
  console.log('--- JS SCRIPT STARTING ---');
  console.log(`📡 Target DB: ${process.env.GLOBAL_DB_NAME} on ${process.env.GLOBAL_DB_HOST || '127.0.0.1'}:${process.env.GLOBAL_DB_PORT || '5433'}`);
  try {
    console.log('💉 Initializing Database...');
    await medicationDB.initialize();
    console.log('✅ Connected.');
    
    const repo = medicationDB.getRepository(MedicationCatalogSchema);

    console.log('🧹 Clearing table (TRUNCATE CASCADE)...');
    await medicationDB.query('TRUNCATE TABLE medication_catalog CASCADE');
    console.log('✅ Table Cleared.');

    let totalCount = 0;
    for (const fileObj of FILES) {
      console.log(`📄 Processing: ${path.basename(fileObj.path)}...`);
      if (!fs.existsSync(fileObj.path)) {
        console.warn(`⚠️ Not found: ${fileObj.path}`);
        continue;
      }

      const medications = await processFile(fileObj.path, fileObj.status);
      console.log(`📦 Found ${medications.length} items. Saving...`);
      
      const batchSize = 250;
      for (let i = 0; i < medications.length; i += batchSize) {
        const batch = medications.slice(i, i + batchSize);
        await repo.save(batch);
        if (i % 1000 === 0) process.stdout.write(`.`);
      }
      
      totalCount += medications.length;
      console.log(`\n✅ Done ${fileObj.status}`);
    }

    console.log(`\n✨ FINISHED. Total: ${totalCount}`);

    console.log('📊 Verification:');
    const stats = await medicationDB.query('SELECT status, count(*) FROM medication_catalog GROUP BY status');
    console.table(stats);
  } catch (err) {
    console.error('❌ Failed:', err);
  } finally {
    if (medicationDB.isInitialized) await medicationDB.destroy();
  }
}

run();
