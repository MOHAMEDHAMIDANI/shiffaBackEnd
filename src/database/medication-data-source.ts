import { DataSource } from 'typeorm';
import * as dotenv from 'dotenv';
import { MedicationCatalogEntity } from '../medication_catalog/entity/medication_catalog.entity';
import { ClinicMedicationEntity } from '../medication_catalog/entity/clinic_medication.entity';

dotenv.config();

export default new DataSource({
  type: 'postgres',
  host: process.env.GLOBAL_DB_HOST || '127.0.0.1',
  port: parseInt(process.env.GLOBAL_DB_PORT || '5433', 10),
  username: process.env.GLOBAL_DB_USERNAME,
  password: process.env.GLOBAL_DB_PASSWORD,
  database: process.env.GLOBAL_DB_NAME,
  entities: [MedicationCatalogEntity, ClinicMedicationEntity],
  migrations: [__dirname + '/medication-migrations/*{.ts,.js}'],
  migrationsTableName: 'typeorm_migrations_global',
  logging: true,
});
