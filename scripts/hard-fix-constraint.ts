import { DataSource } from 'typeorm';
import * as dotenv from 'dotenv';

dotenv.config();

async function run() {
  const dataSource = new DataSource({
    type: 'postgres',
    host: process.env.DB_HOST || 'localhost',
    port: parseInt(process.env.DB_PORT, 10) || 5432,
    username: process.env.DB_USERNAME,
    password: process.env.DB_PASSWORD,
    database: process.env.DB_NAME,
  });

  try {
    await dataSource.initialize();
    console.log('--- Searching for "9f9596ccb3fe8e63358d9bfcbdb" ---');
    
    // Search in constraints
    const constraints = await dataSource.query(`
      SELECT conname, n.nspname as schema, t.relname as table
      FROM pg_constraint c
      JOIN pg_namespace n ON n.oid = c.connamespace
      JOIN pg_class t ON t.oid = c.conrelid
      WHERE conname LIKE '%9f9596ccb3fe8e63358d9bfcbdb%';
    `);
    console.log('In constraints:', JSON.stringify(constraints, null, 2));

    // Search in indices
    const indices = await dataSource.query(`
      SELECT indexname, n.nspname as schema, t.relname as table
      FROM pg_indexes i
      JOIN pg_namespace n ON n.oid = (SELECT oid FROM pg_namespace WHERE nspname = i.schemaname)
      JOIN pg_class t ON t.oid = (SELECT oid FROM pg_class WHERE relname = i.tablename AND relnamespace = n.oid)
      WHERE indexname LIKE '%9f9596ccb3fe8e63358d9bfcbdb%';
    `);
    console.log('In indices:', JSON.stringify(indices, null, 2));

    // Drop them if found
    for (const c of constraints) {
      console.log(`Dropping constraint ${c.schema}.${c.conname}...`);
      await dataSource.query(`ALTER TABLE "${c.schema}"."${c.table}" DROP CONSTRAINT IF EXISTS "${c.conname}" CASCADE`);
    }
    for (const i of indices) {
      console.log(`Dropping index ${i.schema}.${i.indexname}...`);
      await dataSource.query(`DROP INDEX IF EXISTS "${i.schema}"."${i.indexname}" CASCADE`);
    }

    // Now, ensure the PARTIAL index exists
    console.log('Ensuring partial index exists...');
    const indexName = 'IDX_APPOINTMENT_SLOT_ACTIVE';
    await dataSource.query(`DROP INDEX IF EXISTS "${indexName}"`);
    await dataSource.query(`
      CREATE UNIQUE INDEX "${indexName}" 
      ON "appointment" ("slot_id") 
      WHERE "status" NOT IN ('CANCELLED', 'NO_SHOW')
    `);
    console.log('Partial index created/updated.');

    console.log('Done.');
  } catch (error) {
    console.error('Error:', error);
  } finally {
    await dataSource.destroy();
  }
}

run();
