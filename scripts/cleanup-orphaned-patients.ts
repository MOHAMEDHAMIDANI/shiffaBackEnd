import { Client } from 'pg';
import * as dotenv from 'dotenv';
import * as path from 'path';

async function cleanup() {
  // Load .env from the root directory
  dotenv.config({ path: path.join(__dirname, '../.env') });

  const client = new Client({
    host: process.env.DB_HOST,
    port: parseInt(process.env.DB_PORT || '5432', 10),
    user: process.env.DB_USERNAME,
    password: process.env.DB_PASSWORD,
    database: process.env.DB_NAME,
  });

  try {
    await client.connect();
    console.log('Connected to the database.');

    // Diagnose columns
    const columnsQuery = `
      SELECT column_name 
      FROM information_schema.columns 
      WHERE table_name = 'patient_clinic';
    `;
    const colRes = await client.query(columnsQuery);
    const columns = colRes.rows.map(r => r.column_name);
    console.log('Columns in patient_clinic:', columns.join(', '));

    const branchCol = columns.includes('branch_id') ? 'branch_id' : (columns.includes('clinic_id') ? 'clinic_id' : null);

    if (!branchCol) {
      console.log('Could not find branch_id or clinic_id column in patient_clinic.');
      return;
    }

    console.log(`Using column "${branchCol}" for branch reference.`);

    // Identify orphaned records
    const checkQuery = `
      SELECT pc.id, pc."${branchCol}" as branch_ref
      FROM "patient_clinic" pc
      LEFT JOIN "clinic_branch" cb ON pc."${branchCol}" = cb."id"
      WHERE cb."id" IS NULL;
    `;
    
    const orphans = await client.query(checkQuery);
    console.log(`Found ${orphans.rowCount} orphaned records in patient_clinic.`);

    if (orphans.rowCount && orphans.rowCount > 0) {
      // Delete orphaned records
      const deleteQuery = `
        DELETE FROM "patient_clinic" 
        WHERE "${branchCol}" IN (
          SELECT pc."${branchCol}"
          FROM "patient_clinic" pc
          LEFT JOIN "clinic_branch" cb ON pc."${branchCol}" = cb."id"
          WHERE cb."id" IS NULL
        );
      `;
      
      const result = await client.query(deleteQuery);
      console.log(`Successfully deleted ${result.rowCount} orphaned records.`);
    } else {
      console.log('No orphaned records found.');
    }

  } catch (err) {
    console.error('Error during cleanup:', err);
  } finally {
    await client.end();
    console.log('Database connection closed.');
  }
}

cleanup();
