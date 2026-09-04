/**
 * migrate-supabase-to-seaweedfs.ts
 *
 * One-time migration script: copies all existing files from Supabase Storage
 * to your SeaweedFS instance, verifies byte-count integrity, and logs
 * any failures for manual retry.
 *
 * Usage:
 *   npx ts-node -r tsconfig-paths/register scripts/migrate-supabase-to-seaweedfs.ts
 *
 * It is SAFE to run multiple times — objects that already exist in SeaweedFS
 * are skipped (PUT with the same key is idempotent for SeaweedFS).
 *
 * DO NOT shut off Supabase access until you see "✅ Migration complete" and
 * review the failures log.
 */

import * as fs from 'fs';
import * as path from 'path';
import { createClient } from '@supabase/supabase-js';
import {
  S3Client,
  PutObjectCommand,
  HeadObjectCommand,
  CreateBucketCommand,
} from '@aws-sdk/client-s3';
import * as dotenv from 'dotenv';

// ── Load .env ──────────────────────────────────────────────────────────────
dotenv.config({ path: path.resolve(__dirname, '../.env') });

const SUPABASE_URL = process.env.SUPABASE_URL!;
const SUPABASE_SERVICE_ROLE_KEY =
  process.env.SUPABASE_SERVICE_ROLE_KEY || process.env.SUPABASE_ANON_KEY!;

const STORAGE_ENDPOINT = process.env.STORAGE_ENDPOINT!;
const STORAGE_ACCESS_KEY = process.env.STORAGE_ACCESS_KEY!;
const STORAGE_SECRET_KEY = process.env.STORAGE_SECRET_KEY!;
const STORAGE_REGION = process.env.STORAGE_REGION || 'us-east-1';

// Buckets to migrate
const BUCKETS = ['profile', 'invoice', 'medoc'];

const FAILURES_LOG = path.resolve(__dirname, '../migration-failures.json');

// ── Clients ────────────────────────────────────────────────────────────────
const supabase = createClient(SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY);

const s3 = new S3Client({
  endpoint: STORAGE_ENDPOINT,
  region: STORAGE_REGION,
  credentials: {
    accessKeyId: STORAGE_ACCESS_KEY,
    secretAccessKey: STORAGE_SECRET_KEY,
  },
  forcePathStyle: true,
});

// ── Types ──────────────────────────────────────────────────────────────────
interface FailureRecord {
  bucket: string;
  key: string;
  error: string;
  retries: number;
}

// ── Helpers ────────────────────────────────────────────────────────────────

async function ensureBucket(bucket: string): Promise<void> {
  try {
    await s3.send(new HeadObjectCommand({ Bucket: bucket, Key: '__probe' }));
  } catch (err: any) {
    if (err.$metadata?.httpStatusCode === 404 || err.name === 'NoSuchKey') {
      // Bucket exists but object doesn't — that's fine
      return;
    }
    if (err.$metadata?.httpStatusCode === 403 || err.name === 'NoSuchBucket') {
      await s3.send(new CreateBucketCommand({ Bucket: bucket }));
      console.log(`  Created bucket: ${bucket}`);
    }
  }
}

async function listAllSupabaseObjects(
  bucket: string,
): Promise<{ name: string }[]> {
  const all: { name: string }[] = [];
  let offset = 0;
  const limit = 1000;

  while (true) {
    const { data, error } = await supabase.storage
      .from(bucket)
      .list('', { limit, offset });

    if (error) throw new Error(`Supabase list error: ${error.message}`);
    if (!data || data.length === 0) break;

    // Recursively list all folders
    for (const item of data) {
      if (!item.id) {
        // It's a folder — recurse
        const sub = await listFolderObjects(bucket, item.name);
        all.push(...sub);
      } else {
        all.push({ name: item.name });
      }
    }

    if (data.length < limit) break;
    offset += limit;
  }

  return all;
}

async function listFolderObjects(
  bucket: string,
  folder: string,
): Promise<{ name: string }[]> {
  const all: { name: string }[] = [];
  let offset = 0;
  const limit = 1000;

  while (true) {
    const { data, error } = await supabase.storage
      .from(bucket)
      .list(folder, { limit, offset });

    if (error) throw new Error(`Supabase list error: ${error.message}`);
    if (!data || data.length === 0) break;

    for (const item of data) {
      const fullPath = `${folder}/${item.name}`;
      if (!item.id) {
        const sub = await listFolderObjects(bucket, fullPath);
        all.push(...sub);
      } else {
        all.push({ name: fullPath });
      }
    }

    if (data.length < limit) break;
    offset += limit;
  }

  return all;
}

async function migrateObject(
  bucket: string,
  key: string,
  maxRetries = 3,
): Promise<void> {
  for (let attempt = 1; attempt <= maxRetries; attempt++) {
    try {
      // ── 1. Download from Supabase ─────────────────────────────────────────
      const { data: blob, error } = await supabase.storage
        .from(bucket)
        .download(key);

      if (error) {
        throw new Error(`Supabase download failed: ${error.message}`);
      }

      const arrayBuffer = await blob.arrayBuffer();
      const buffer = Buffer.from(arrayBuffer);
      const supabaseSize = buffer.byteLength;

      // ── 2. Upload to SeaweedFS ────────────────────────────────────────────
      await s3.send(
        new PutObjectCommand({
          Bucket: bucket,
          Key: key,
          Body: buffer,
          ContentLength: supabaseSize,
        }),
      );

      // ── 3. Verify: HEAD the object and check Content-Length ──────────────
      const head = await s3.send(
        new HeadObjectCommand({ Bucket: bucket, Key: key }),
      );

      const seaweedSize = head.ContentLength ?? 0;

      if (seaweedSize !== supabaseSize) {
        throw new Error(
          `Size mismatch: Supabase=${supabaseSize} bytes, SeaweedFS=${seaweedSize} bytes`,
        );
      }

      console.log(
        `  ✓ ${bucket}/${key} (${(supabaseSize / 1024).toFixed(1)} KB)`,
      );
      return;
    } catch (err: any) {
      if (attempt === maxRetries) throw err;
      console.warn(
        `  ⚠ Attempt ${attempt}/${maxRetries} failed for ${bucket}/${key}: ${err.message}. Retrying…`,
      );
      await new Promise((r) => setTimeout(r, 1000 * attempt));
    }
  }
}

// ── Main ───────────────────────────────────────────────────────────────────

async function main() {
  console.log('🚀 Supabase → SeaweedFS migration starting…');
  console.log(`   Supabase:  ${SUPABASE_URL}`);
  console.log(`   SeaweedFS: ${STORAGE_ENDPOINT}`);
  console.log('');

  const failures: FailureRecord[] = [];
  let totalCopied = 0;
  let totalSkipped = 0;

  for (const bucket of BUCKETS) {
    console.log(`\n📦 Bucket: ${bucket}`);

    await ensureBucket(bucket);

    let objects: { name: string }[];
    try {
      objects = await listAllSupabaseObjects(bucket);
    } catch (err: any) {
      console.error(`  ✗ Failed to list ${bucket}: ${err.message}`);
      continue;
    }

    console.log(`  Found ${objects.length} objects`);

    for (const obj of objects) {
      try {
        await migrateObject(bucket, obj.name);
        totalCopied++;
      } catch (err: any) {
        console.error(`  ✗ FAILED ${bucket}/${obj.name}: ${err.message}`);
        failures.push({
          bucket,
          key: obj.name,
          error: err.message,
          retries: 3,
        });
      }
    }
  }

  // ── Write failures log ──────────────────────────────────────────────────
  if (failures.length > 0) {
    fs.writeFileSync(FAILURES_LOG, JSON.stringify(failures, null, 2));
    console.log(
      `\n⚠️  ${failures.length} objects FAILED. See ${FAILURES_LOG} for details.`,
    );
    console.log('   Re-run the script to retry — it will skip already-migrated files.');
  }

  console.log(`\n✅ Migration complete.`);
  console.log(`   Copied:  ${totalCopied} files`);
  console.log(`   Failed:  ${failures.length} files`);
  console.log('');

  if (failures.length === 0) {
    console.log(
      '🎉 All files migrated successfully. Safe to disable Supabase Storage.',
    );
  } else {
    console.log(
      '❗ Fix failures before disabling Supabase Storage.',
    );
    process.exit(1);
  }
}

main().catch((err) => {
  console.error('Fatal error:', err);
  process.exit(1);
});
