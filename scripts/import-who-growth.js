/**
 * Import the WHO Child Growth Standards (LMS by day, 0-1856 days) into
 * who_growth_lms, used by the carnet de santé growth charts (percentiles).
 *
 * 1. Download the official "expanded tables" (z-scores, by day) from
 *    https://www.who.int/tools/child-growth-standards/standards :
 *      weight-for-age          → wfa_boys_*.txt|csv, wfa_girls_*
 *      length/height-for-age   → lhfa_boys_*, lhfa_girls_*
 *      head circumference      → hcfa_boys_*, hcfa_girls_*
 *    (export each sheet as .txt / .csv if you downloaded the .xlsx files).
 * 2. Put them in one folder and run:
 *      node scripts/import-who-growth.js path/to/folder [--dry-run]
 *
 * Each file needs a header line with the columns Day (or Age), L, M, S.
 * Re-running replaces the rows of the indicators found.
 */
const fs = require('fs');
const path = require('path');
const { Client } = require('pg');
require('dotenv').config();

const dir = process.argv[2];
const dryRun = process.argv.includes('--dry-run');
if (!dir || !fs.existsSync(dir)) {
  console.error('Usage: node scripts/import-who-growth.js <folder with WHO files> [--dry-run]');
  process.exit(1);
}

function parse(file) {
  const text = fs.readFileSync(file, 'utf8').replace(/\r/g, '');
  const lines = text.split('\n').filter((l) => l.trim());
  const sep = lines[0].includes('\t') ? '\t' : lines[0].includes(';') ? ';' : ',';
  const head = lines[0].split(sep).map((h) => h.trim().toLowerCase());
  const iAge = head.findIndex((h) => h === 'day' || h === 'age' || h === 'days');
  const iL = head.indexOf('l');
  const iM = head.indexOf('m');
  const iS = head.indexOf('s');
  if ([iAge, iL, iM, iS].some((i) => i < 0)) throw new Error(`${path.basename(file)}: columns Day/L/M/S not found`);
  return lines.slice(1).map((l) => {
    const c = l.split(sep).map((x) => x.trim().replace(',', '.'));
    return { age: Math.round(Number(c[iAge])), l: Number(c[iL]), m: Number(c[iM]), s: Number(c[iS]) };
  }).filter((r) => Number.isFinite(r.age) && Number.isFinite(r.m) && r.m > 0);
}

(async () => {
  const files = fs.readdirSync(dir).filter((f) => /\.(txt|csv|tsv)$/i.test(f));
  const plan = [];
  for (const f of files) {
    const m = /^(wfa|lhfa|hcfa)[_-](boys|girls)/i.exec(f);
    if (!m) continue;
    const rows = parse(path.join(dir, f));
    plan.push({ indicator: m[1].toLowerCase(), sex: m[2].toLowerCase() === 'boys' ? 'M' : 'F', rows, file: f });
  }
  if (!plan.length) {
    console.error('No WHO file recognised (names must start with wfa_boys, wfa_girls, lhfa_..., hcfa_...).');
    process.exit(1);
  }
  for (const p of plan) console.log(`${p.file}: ${p.indicator} ${p.sex} — ${p.rows.length} rows`);
  if (dryRun) return;

  const client = new Client({
    host: process.env.DB_HOST || '127.0.0.1',
    port: parseInt(process.env.DB_PORT || '5432', 10),
    user: process.env.DB_USERNAME,
    password: process.env.DB_PASSWORD,
    database: process.env.DB_NAME,
  });
  await client.connect();
  try {
    await client.query('BEGIN');
    for (const p of plan) {
      await client.query('DELETE FROM who_growth_lms WHERE indicator = $1 AND sex = $2', [p.indicator, p.sex]);
      for (let i = 0; i < p.rows.length; i += 500) {
        const chunk = p.rows.slice(i, i + 500);
        const values = [];
        const params = [];
        chunk.forEach((r, j) => {
          const b = j * 6;
          values.push(`($${b + 1}, $${b + 2}, $${b + 3}, $${b + 4}, $${b + 5}, $${b + 6})`);
          params.push(p.indicator, p.sex, r.age, r.l, r.m, r.s);
        });
        await client.query(`INSERT INTO who_growth_lms (indicator, sex, age_days, l, m, s) VALUES ${values.join(',')}`, params);
      }
    }
    await client.query('COMMIT');
    console.log('WHO growth standards imported.');
  } catch (e) {
    await client.query('ROLLBACK');
    console.error(e.message);
    process.exit(1);
  } finally {
    await client.end();
  }
})();
