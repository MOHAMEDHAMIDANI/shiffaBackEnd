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
    
    console.log('--- Targeted check for slot_id uniqueness ---');
    const indices = await dataSource.query(`
      SELECT 
          i.relname as index_name,
          a.attname as column_name,
          ix.indisunique as is_unique,
          pg_get_indexdef(ix.indexrelid) as definition
      FROM pg_index ix
      JOIN pg_class i ON i.oid = ix.indexrelid
      JOIN pg_class t ON t.oid = ix.indrelid
      JOIN pg_attribute a ON a.attrelid = t.oid AND a.attnum = ANY(ix.indkey)
      WHERE t.relname = 'appointment' AND a.attname = 'slot_id';
    `);
    
    for (const idx of indices) {
      console.log(`Index: ${idx.index_name}`);
      console.log(`Unique: ${idx.is_unique}`);
      console.log(`Def: ${idx.definition}`);
      console.log('---');
    }

  } catch (error) {
    console.error('Error:', error);
  } finally {
    await dataSource.destroy();
  }
}

run();
