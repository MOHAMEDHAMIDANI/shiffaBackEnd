/**
 * Shrink the photos already in storage (uploaded before uploads were shrunk):
 * facility logos / banners, doctor and user profile photos. Each becomes a WebP
 * no larger than it is shown (logo / profile ≤ 512 px, banner ≤ 1920 px).
 *
 *   npm run images:shrink            # dry run: downloads and measures, changes nothing
 *   npm run images:shrink -- --apply # upload the small copies, point the rows at them,
 *                                    # then delete the old files no row uses any more
 *
 * Only files of our public 'profile' bucket are touched; outside URLs are left.
 * A new file is stored and the rows updated before an old file is deleted.
 */
import 'reflect-metadata';
import * as dotenv from 'dotenv';
import { DataSource } from 'typeorm';
import { StorageService } from '../src/storage/storage.service';
import { shrinkImage, type ImageKind } from '../src/common/image/shrink-image';

dotenv.config();

const dataSource = new DataSource({
  type: 'postgres',
  host: process.env.DB_HOST || 'localhost',
  port: parseInt(process.env.DB_PORT ?? '', 10) || 5432,
  username: process.env.DB_USERNAME,
  password: process.env.DB_PASSWORD,
  database: process.env.DB_NAME,
});
const storage = new StorageService({ get: (k: string, d?: any) => process.env[k] ?? d } as any);
const BUCKET = 'profile';

const TARGETS: Array<{ table: string; column: string; kind: ImageKind }> = [
  { table: 'clinic', column: 'logoImageUrl', kind: 'logo' },
  { table: 'clinic', column: 'bannerImageUrl', kind: 'banner' },
  { table: 'clinic_branch', column: 'logoImageUrl', kind: 'logo' },
  { table: 'clinic_branch', column: 'bannerImageUrl', kind: 'banner' },
  { table: 'doctor', column: 'profileImageUrl', kind: 'avatar' },
  { table: 'user', column: 'profileImageUrl', kind: 'avatar' },
];
const MIME: Record<string, string> = { jpg: 'image/jpeg', jpeg: 'image/jpeg', png: 'image/png', webp: 'image/webp', heic: 'image/heic', heif: 'image/heif' };

async function main() {
  const apply = process.argv.includes('--apply');
  await dataSource.initialize();
  // every URL once, with the largest size it is shown at (a banner wins over a logo)
  const urls = new Map<string, ImageKind>();
  const rank: Record<ImageKind, number> = { logo: 0, avatar: 0, banner: 1 };
  for (const t of TARGETS) {
    const rows: Array<{ url: string }> = await dataSource.query(
      `SELECT DISTINCT "${t.column}" AS url FROM "${t.table}" WHERE "${t.column}" IS NOT NULL AND "${t.column}" <> ''`,
    );
    for (const r of rows) {
      const prev = urls.get(r.url);
      if (!prev || rank[t.kind] > rank[prev]) urls.set(r.url, t.kind);
    }
  }
  let before = 0;
  let after = 0;
  let done = 0;
  let skipped = 0;
  for (const [url, kind] of urls) {
    let key = storage.extractObjectKeyFromUrl(BUCKET, url);
    if (!key || /\.webp$/i.test(key)) { skipped++; continue; }
    const ext = (key.split('.').pop() || '').toLowerCase();
    let buf: Buffer;
    try {
      try {
        buf = await storage.downloadFile(BUCKET, key);
      } catch (e) {
        // the URL may carry the name %-encoded (spaces…): try the plain name
        const plain = decodeURIComponent(key);
        if (plain === key) throw e;
        buf = await storage.downloadFile(BUCKET, plain);
        key = plain;
      }
    } catch (e: any) {
      console.log(`  ?? ${key}: cannot read (${e.message}) — left as is`);
      skipped++;
      continue;
    }
    const small = await shrinkImage(buf, MIME[ext] ?? 'image/jpeg', kind);
    if (!small) { skipped++; continue; }
    before += buf.length;
    after += small.buffer.length;
    console.log(`  ${key}: ${Math.round(buf.length / 1024)} KB → ${Math.round(small.buffer.length / 1024)} KB (${kind})`);
    if (!apply) { done++; continue; }
    const newKey = key.replace(/\.[^./]+$/, '') + '.webp';
    await storage.uploadExactBuffer(BUCKET, newKey, small.buffer, small.mimetype);
    const newUrl = storage.getPublicUrl(BUCKET, newKey);
    await dataSource.transaction(async (m) => {
      for (const t of TARGETS) await m.query(`UPDATE "${t.table}" SET "${t.column}" = $1 WHERE "${t.column}" = $2`, [newUrl, url]);
    });
    // the old file goes only when nothing points at it any more
    let still = 0;
    for (const t of TARGETS) {
      const [r] = await dataSource.query(`SELECT COUNT(*)::int AS n FROM "${t.table}" WHERE "${t.column}" = $1`, [url]);
      still += r.n;
    }
    if (!still) await storage.deleteExactFile(BUCKET, key).catch((e) => console.log(`  (old file kept: ${e.message})`));
    done++;
  }
  console.log(`\n${apply ? 'Shrunk' : 'Would shrink'} ${done} photos: ${(before / 1048576).toFixed(1)} MB → ${(after / 1048576).toFixed(1)} MB; ${skipped} left as is.`);
  if (!apply && done) console.log('Run again with --apply to write.');
  await dataSource.destroy();
}

main().catch(async (e) => {
  console.error(e);
  await dataSource.destroy().catch(() => undefined);
  process.exit(1);
});
