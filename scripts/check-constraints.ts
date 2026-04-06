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
    logging: false,
  });

  try {
    await dataSource.initialize();
    console.log('--- Constraints on "appointment" table ---');
    const constraints = await dataSource.query(`
      SELECT conname as constraint_name, contype as constraint_type
      FROM pg_constraint
      WHERE conrelid = '"appointment"'::regclass;
    `);
    console.table(constraints);

    console.log('\n--- Indices on "appointment" table ---');
    const indices = await dataSource.query(`
      SELECT indexname, indexdef
      FROM pg_indexes
      WHERE tablename = 'appointment';
    `);
    console.log(JSON.stringify(indices, null, 2));

    console.log('\n--- Columns in unique constraints ---');
    const uniqueCols = await dataSource.query(`
      SELECT 
          conname as constraint_name, 
          pg_get_constraintdef(c.oid) as constraint_definition
      FROM pg_constraint c
      JOIN pg_namespace n ON n.oid = c.connamespace
      WHERE contype = 'u' AND conrelid = '"appointment"'::regclass;
    `);
    console.log(JSON.stringify(uniqueCols, null, 2));

  } catch (error) {
    console.error('Error:', error);
  } finally {
    await dataSource.destroy();
  }
}

run();
