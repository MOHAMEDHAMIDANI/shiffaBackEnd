const { Client } = require('pg');

const client = new Client({
  host: 'localhost',
  port: 5432,
  user: 'mohamed',
  password: 'shiffa',
  database: 'shiffa'
});

async function run() {
  await client.connect();
  try {
    await client.query(`DROP TYPE IF EXISTS appointment_status_enum_old CASCADE;`);
    console.log('Dropped old enum');
    // We can also drop the current enum to let typeorm recreate it
    // WARNING: This will drop the default constraint and column types dependent on it
    // Actually, let's just alter the current enum to add the value if it's missing
    await client.query(`ALTER TYPE appointment_status_enum ADD VALUE IF NOT EXISTS 'NEEDS_RESCHEDULING';`);
    console.log('Added NEEDS_RESCHEDULING to enum');
  } catch (err) {
    console.error(err);
  } finally {
    await client.end();
  }
}

run();
