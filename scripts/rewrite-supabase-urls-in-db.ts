/**
 * rewrite-supabase-urls-in-db.ts
 */

import { DataSource } from 'typeorm';
import * as dotenv from 'dotenv';
import * as path from 'path';

dotenv.config({ path: path.resolve(__dirname, '../.env') });

const SUPABASE_BASE = 'https://dufgsyxloggvufwnxrtz.supabase.co/storage/v1/object/public';
let NEW_BASE = process.env.STORAGE_PUBLIC_BASE_URL || 'http://localhost:8333';
NEW_BASE = NEW_BASE.replace(/\/$/, '');

const dataSource = new DataSource({
  type: 'postgres',
  host: process.env.DB_HOST,
  port: parseInt(process.env.DB_PORT || '5432', 10),
  username: process.env.DB_USERNAME,
  password: process.env.DB_PASSWORD,
  database: process.env.DB_NAME,
  ssl: process.env.DB_SSL === 'true' ? { rejectUnauthorized: false } : false,
});

async function main() {
  console.log(`🚀 Connecting to database ${process.env.DB_NAME}...`);
  await dataSource.initialize();
  console.log(`Replacing '${SUPABASE_BASE}' with '${NEW_BASE}'`);

  try {
    // 1. Users
    const usersRes = await dataSource.query(`
      UPDATE "user"
      SET "profileImageUrl" = REPLACE("profileImageUrl", $1, $2)
      WHERE "profileImageUrl" LIKE $3
    `, [SUPABASE_BASE, NEW_BASE, `${SUPABASE_BASE}%`]);
    console.log(`Updated ${usersRes[1]} users.`);

    // 2. Clinic table (logoImageUrl)
    const clinicsLogoRes = await dataSource.query(`
      UPDATE clinic 
      SET "logoImageUrl" = REPLACE("logoImageUrl", $1, $2)
      WHERE "logoImageUrl" LIKE $3
    `, [SUPABASE_BASE, NEW_BASE, `${SUPABASE_BASE}%`]);
    console.log(`Updated ${clinicsLogoRes[1]} clinic logos (clinic table).`);

    // 3. Clinic table (bannerImageUrl)
    const clinicsBannerRes = await dataSource.query(`
      UPDATE clinic 
      SET "bannerImageUrl" = REPLACE("bannerImageUrl", $1, $2)
      WHERE "bannerImageUrl" LIKE $3
    `, [SUPABASE_BASE, NEW_BASE, `${SUPABASE_BASE}%`]);
    console.log(`Updated ${clinicsBannerRes[1]} clinic banners (clinic table).`);

    // 4. Clinic branch (logoImageUrl)
    const branchLogoRes = await dataSource.query(`
      UPDATE clinic_branch
      SET "logoImageUrl" = REPLACE("logoImageUrl", $1, $2)
      WHERE "logoImageUrl" LIKE $3
    `, [SUPABASE_BASE, NEW_BASE, `${SUPABASE_BASE}%`]);
    console.log(`Updated ${branchLogoRes[1]} branch logos.`);

    // 5. Clinic branch (bannerImageUrl)
    const branchBannerRes = await dataSource.query(`
      UPDATE clinic_branch
      SET "bannerImageUrl" = REPLACE("bannerImageUrl", $1, $2)
      WHERE "bannerImageUrl" LIKE $3
    `, [SUPABASE_BASE, NEW_BASE, `${SUPABASE_BASE}%`]);
    console.log(`Updated ${branchBannerRes[1]} branch banners.`);

    // 4. Invoices (pdf_url)
    const invoicesRes = await dataSource.query(`
      UPDATE billing_invoice 
      SET "pdf_url" = REPLACE("pdf_url", $1, $2)
      WHERE "pdf_url" LIKE $3
    `, [SUPABASE_BASE, NEW_BASE, `${SUPABASE_BASE}%`]);
    console.log(`Updated ${invoicesRes[1]} invoices.`);

    console.log('🎉 All URLs successfully updated in the database!');
  } catch (error) {
    console.error('❌ Error updating database:', error.message);
  } finally {
    await dataSource.destroy();
  }
}

main().catch(err => {
  console.error('Fatal error:', err);
  process.exit(1);
});
