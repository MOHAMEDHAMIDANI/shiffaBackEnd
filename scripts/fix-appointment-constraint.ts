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
    logging: true,
  });

  try {
    await dataSource.initialize();
    console.log('DataSource initialized');

    // The old unique constraint needs to be dropped manually
    // because TypeORM synchronize often fails to transition from
    // a unique constraint to a partial index.
    const constraintName = 'UQ_9f9596ccb3fe8e63358d9bfcbdb';
    
    console.log(`Checking if constraint "${constraintName}" exists...`);
    const checkResult = await dataSource.query(`
      SELECT constraint_name 
      FROM information_schema.table_constraints 
      WHERE table_name = 'appointment' AND constraint_name = '${constraintName}';
    `);

    if (checkResult.length > 0) {
      console.log(`Dropping constraint "${constraintName}"...`);
      await dataSource.query(`ALTER TABLE "appointment" DROP CONSTRAINT "${constraintName}"`);
      console.log('Constraint dropped successfully.');
    } else {
      console.log(`Constraint "${constraintName}" not found. It might have already been dropped.`);
    }

    // Now check if the partial index exists, if not, it should be created by sync next time app starts
    // but we can also manually ensure it here if we want.
    
    console.log('Done.');
  } catch (error) {
    console.error('Error fixing constraint:', error);
  } finally {
    await dataSource.destroy();
  }
}

run();
