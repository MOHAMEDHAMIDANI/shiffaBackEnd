/**
 * Normalize stored specialty text to catalog keys
 * (src/specialty/catalog/specialties.data.ts).
 *
 *   npm run specialties:normalize            # dry run: report only, changes nothing
 *   npm run specialties:normalize -- --apply # write the keys
 *
 * Touches doctor.specialization and referral.specialty. Values that cannot be
 * resolved are left as they are and listed, to fix by hand (or by adding an
 * alias to the catalog and running again).
 */
import 'reflect-metadata';
import * as dotenv from 'dotenv';
import { DataSource } from 'typeorm';
import { resolveSpecialty } from '../src/specialty/catalog/specialty-catalog.service';

dotenv.config();

// Raw SQL only: no entities (loading every entity here fails on metadata).
const dataSource = new DataSource({
  type: 'postgres',
  host: process.env.DB_HOST || 'localhost',
  port: parseInt(process.env.DB_PORT ?? '', 10) || 5432,
  username: process.env.DB_USERNAME,
  password: process.env.DB_PASSWORD,
  database: process.env.DB_NAME,
});

const TARGETS: Array<{ table: string; column: string }> = [
  { table: 'doctor', column: 'specialization' },
  { table: 'referral', column: 'specialty' },
];

async function main() {
  const apply = process.argv.includes('--apply');
  await dataSource.initialize();
  try {
    for (const { table, column } of TARGETS) {
      const rows: Array<{ value: string; n: string }> = await dataSource.query(
        `SELECT "${column}" AS value, COUNT(*) AS n FROM "${table}"
          WHERE "${column}" IS NOT NULL AND "${column}" <> '' GROUP BY 1 ORDER BY 2 DESC`,
      );
      const changes: Array<{ from: string; to: string; n: number }> = [];
      const unknown: Array<{ value: string; n: number }> = [];
      for (const r of rows) {
        const key = resolveSpecialty(r.value);
        if (!key) unknown.push({ value: r.value, n: Number(r.n) });
        else if (key !== r.value) changes.push({ from: r.value, to: key, n: Number(r.n) });
      }
      console.log(`\n== ${table}.${column}: ${rows.length} distinct values`);
      for (const c of changes) console.log(`  ${JSON.stringify(c.from)} → ${c.to}  (${c.n} rows)`);
      for (const u of unknown) console.log(`  ?? ${JSON.stringify(u.value)}  (${u.n} rows) — not resolved, left as is`);
      if (!changes.length && !unknown.length) console.log('  already normalized');

      if (apply && changes.length) {
        await dataSource.transaction(async (m) => {
          for (const c of changes) {
            await m.query(`UPDATE "${table}" SET "${column}" = $1 WHERE "${column}" = $2`, [c.to, c.from]);
          }
        });
        console.log(`  applied ${changes.length} mappings`);
      }
    }
    if (!apply) console.log('\nDry run: nothing written. Re-run with --apply to write.');
  } finally {
    await dataSource.destroy();
  }
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
