import { Injectable, Logger, NotFoundException, OnModuleInit } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import {
  S3Client,
  PutObjectCommand,
  GetObjectCommand,
  DeleteObjectCommand,
  CreateBucketCommand,
  HeadBucketCommand,
  HeadObjectCommand,
} from '@aws-sdk/client-s3';
import { createHash, randomUUID } from 'crypto';
import { Transform } from 'stream';
import { getSignedUrl } from '@aws-sdk/s3-request-presigner';
import { Upload } from '@aws-sdk/lib-storage';
import { Readable } from 'stream';

export interface UploadFileOptions {
  bucket: 'profile' | 'invoice' | 'medoc' | string;
  folder?: string;
  previousPublicUrl?: string | null;
  upsert?: boolean;
}

/**
 * Provider-agnostic storage service backed by any S3-compatible store.
 *
 * Local dev  → SeaweedFS  (docker-compose.seaweedfs.yml)
 * VPS prod   → SeaweedFS  (same docker setup on your server)
 * Future     → Cloudflare R2 / Supabase / AWS S3 — just swap .env vars
 *
 * Bucket visibility:
 *  - profile  → public  (avatars, clinic logos/banners — direct URL)
 *  - invoice  → private (encrypted PDFs — presigned URL with TTL)
 *  - medoc    → private (encrypted medical docs — backend-only download)
 */
@Injectable()
export class StorageService implements OnModuleInit {
  private readonly logger = new Logger(StorageService.name);
  private readonly client: S3Client;
  private readonly publicBaseUrl: string;

  /** Buckets that allow direct public URL access (no auth needed). */
  private readonly PUBLIC_BUCKETS = new Set(['profile']);

  constructor(private readonly config: ConfigService) {
    this.client = new S3Client({
      endpoint: config.get<string>('STORAGE_ENDPOINT'),
      region: config.get<string>('STORAGE_REGION', 'us-east-1'),
      credentials: {
        accessKeyId: config.get<string>('STORAGE_ACCESS_KEY'),
        secretAccessKey: config.get<string>('STORAGE_SECRET_KEY'),
      },
      // Required for path-style access (SeaweedFS, MinIO, R2)
      forcePathStyle: true,
    });

    this.publicBaseUrl = (
      config.get<string>('STORAGE_PUBLIC_BASE_URL') ||
      config.get<string>('STORAGE_ENDPOINT') ||
      ''
    ).replace(/\/$/, '');
  }

  // ─── Lifecycle ─────────────────────────────────────────────────────────────

  async onModuleInit(): Promise<void> {
    await this.ensureBucketsExist();
  }

  /**
   * Auto-create the three required buckets on startup if they don't exist.
   * Safe to call multiple times (idempotent).
   */
  private async ensureBucketsExist(): Promise<void> {
    // releases → private (mobile app APKs, streamed by /public/app/download)
    const buckets = ['profile', 'invoice', 'medoc', 'releases'];
    for (const bucket of buckets) {
      try {
        await this.client.send(new HeadBucketCommand({ Bucket: bucket }));
        this.logger.log(`Bucket "${bucket}" exists ✓`);
      } catch (err: any) {
        const status = err.$metadata?.httpStatusCode;
        if (
          status === 404 ||
          err.name === 'NoSuchBucket' ||
          err.name === 'NotFound'
        ) {
          try {
            await this.client.send(new CreateBucketCommand({ Bucket: bucket }));
            this.logger.log(`Created bucket "${bucket}" ✓`);
          } catch (createErr: any) {
            this.logger.error(
              `Failed to create bucket "${bucket}": ${createErr.message}`,
            );
          }
        } else {
          this.logger.warn(
            `Could not verify bucket "${bucket}" (status ${status}): ${err.message}`,
          );
        }
      }
    }
  }

  /** Health check for the admin portal: is the object storage reachable? */
  async ping(): Promise<{ ok: boolean; ms: number; error?: string }> {
    const t0 = Date.now();
    try {
      await this.client.send(new HeadBucketCommand({ Bucket: 'profile' }));
      return { ok: true, ms: Date.now() - t0 };
    } catch (e: any) {
      return { ok: false, ms: Date.now() - t0, error: e?.name || e?.message || 'unreachable' };
    }
  }

  // ─── URL helpers ──────────────────────────────────────────────────────────

  /**
   * Direct public URL for files in public buckets (profile).
   * Goes through the reverse proxy in production (e.g. https://storage.yourdomain.com/profile/xxx)
   */
  getPublicUrl(bucket: string, objectKey: string): string {
    return `${this.publicBaseUrl}/${bucket}/${objectKey}`;
  }

  /**
   * Short-lived presigned URL for private bucket files.
   * The URL is generated server-side and never stored in the DB.
   */
  async getSignedDownloadUrl(
    bucket: string,
    objectKey: string,
    expiresIn = 3600,
  ): Promise<string> {
    return getSignedUrl(
      this.client,
      new GetObjectCommand({ Bucket: bucket, Key: objectKey }),
      { expiresIn },
    );
  }

  /**
   * Extracts the object key from a full storage URL.
   * Works with both public and presigned URLs.
   */
  extractObjectKeyFromUrl(bucket: string, url: string): string | null {
    if (!url) return null;
    // 1. Direct prefix match: {base}/{bucket}/{key}[?...]
    const prefix = `${this.publicBaseUrl}/${bucket}/`;
    if (url.startsWith(prefix)) {
      return url.slice(prefix.length).split('?')[0] || null;
    }
    // 2. SeaweedFS / Supabase-style markers in case of legacy URLs
    const supabaseMarkers = [
      `/storage/v1/object/public/${bucket}/`,
      `/storage/v1/object/sign/${bucket}/`,
    ];
    for (const marker of supabaseMarkers) {
      const idx = url.indexOf(marker);
      if (idx !== -1) {
        return url.slice(idx + marker.length).split('?')[0] || null;
      }
    }
    // 3. Fallback: match any /{bucket}/ occurrence in URL
    const bucketMarker = `/${bucket}/`;
    const idx = url.indexOf(bucketMarker);
    if (idx !== -1) {
      return url.slice(idx + bucketMarker.length).split('?')[0] || null;
    }
    // 4. If url is already an object key (not a full URL or absolute path)
    if (!url.startsWith('http://') && !url.startsWith('https://') && !url.startsWith('/')) {
      return url.split('?')[0] || null;
    }
    return null;
  }

  // ─── Upload ────────────────────────────────────────────────────────────────

  /**
   * Mirrors SupabaseService.uploadFile()
   * Used by: user.controller (profile images), clinic.controller (logos/banners),
   *          invoice-pdf.service (encrypted PDFs).
   *
   * Returns publicUrl:
   *  - For public buckets → direct CDN URL
   *  - For private buckets → presigned URL (1-year TTL — suitable for invoice storage)
   */
  async uploadFile(
    file: Express.Multer.File,
    options?: UploadFileOptions,
  ): Promise<{ message: string; path: string; publicUrl: string }> {
    const bucket = options?.bucket ?? 'profile';
    const folder = (options?.folder ?? 'shiffa')
      .replace(/^\//, '')
      .replace(/\/$/, '');

    if (!file?.buffer?.length) throw new Error('Empty file');
    const safeOriginal = (file.originalname || 'file')
      .replace(/[^\w.\-() ]+/g, '_')
      .slice(0, 120);
    // Random id: two uploads with the same name can never overwrite each other
    const objectKey = `${folder}/${Date.now()}-${randomUUID().slice(0, 8)}-${safeOriginal}`;

    // 1) store + verify the NEW file first
    await this.uploadExactBuffer(bucket, objectKey, file.buffer, file.mimetype);

    // 2) only then remove the previous one (never before: a failed upload
    //    must not leave the user with nothing)
    if (options?.previousPublicUrl) {
      const prevKey = this.extractObjectKeyFromUrl(bucket, options.previousPublicUrl);
      if (prevKey && prevKey !== objectKey) {
        await this.deleteExactFile(bucket, prevKey).catch((err) =>
          this.logger.warn(`Failed to delete previous file "${prevKey}": ${err.message}`),
        );
      }
    }

    const publicUrl = this.getPublicUrl(bucket, objectKey);

    return {
      message: 'File uploaded successfully',
      path: objectKey,
      publicUrl,
    };
  }

  /**
   * Mirrors SupabaseService.uploadExactBuffer()
   * Uploads a raw Buffer at an exact object key with no timestamp mangling.
   * Used by: medical_document.service (encrypted .enc and .manifest.enc files).
   */
  async uploadExactBuffer(
    bucket: string,
    objectKey: string,
    buffer: Buffer,
    contentType = 'application/octet-stream',
  ): Promise<{ message: string; path: string }> {
    await this.client.send(
      new PutObjectCommand({
        Bucket: bucket,
        Key: objectKey,
        Body: buffer,
        ContentType: contentType,
        ContentLength: buffer.byteLength,
        // Storage rejects the upload if the bytes were altered in transit
        ContentMD5: createHash('md5').update(buffer).digest('base64'),
      }),
    );
    await this.verifyStored(bucket, objectKey, buffer.byteLength);
    return { message: 'Buffer uploaded successfully', path: objectKey };
  }

  /** Size of a stored object, or null if it does not exist. */
  async headObject(bucket: string, objectKey: string): Promise<{ size: number } | null> {
    try {
      const r = await this.client.send(new HeadObjectCommand({ Bucket: bucket, Key: objectKey }));
      return { size: Number(r.ContentLength ?? 0) };
    } catch (e: any) {
      if (e?.name === 'NotFound' || e?.name === 'NoSuchKey' || e?.$metadata?.httpStatusCode === 404) return null;
      throw e;
    }
  }

  /**
   * Confirms the object really landed in storage with the expected size.
   * On mismatch the partial object is removed and the upload fails, so the
   * caller never records a file that is missing or truncated.
   */
  private async verifyStored(bucket: string, objectKey: string, expectedBytes: number) {
    const head = await this.headObject(bucket, objectKey);
    if (!head || head.size !== expectedBytes) {
      await this.deleteExactFile(bucket, objectKey).catch(() => undefined);
      throw new Error(
        `Upload verification failed for "${objectKey}": expected ${expectedBytes} bytes, storage has ${head ? head.size : 'nothing'}`,
      );
    }
  }

  /**
   * Uploads a Readable stream directly to SeaweedFS without buffering the whole
   * file in memory. Prevents OOM kills on large DICOM uploads.
   */
  async uploadExactStream(
    bucket: string,
    objectKey: string,
    stream: Readable,
    contentType = 'application/octet-stream',
  ): Promise<{ message: string; path: string; bytes: number }> {
    // Count what actually goes out, and forward source errors (a plain
    // .pipe() would swallow them and leave the upload hanging).
    let bytes = 0;
    const counter = new Transform({
      transform(chunk, _enc, cb) {
        bytes += chunk.length;
        cb(null, chunk);
      },
    });
    let sourceError: Error | null = null;
    stream.on('error', (e) => {
      sourceError = e;
      counter.destroy(e);
    });
    stream.pipe(counter);

    const upload = new Upload({
      client: this.client,
      params: {
        Bucket: bucket,
        Key: objectKey,
        Body: counter,
        ContentType: contentType,
      },
      queueSize: 4,
      partSize: 5 * 1024 * 1024, // 5MB parts
    });

    try {
      await upload.done();
      if (sourceError) throw sourceError;
    } catch (e) {
      await upload.abort().catch(() => undefined);
      await this.deleteExactFile(bucket, objectKey).catch(() => undefined);
      throw e;
    }
    await this.verifyStored(bucket, objectKey, bytes);
    return { message: 'Stream uploaded successfully', path: objectKey, bytes };
  }

  // ─── Download ─────────────────────────────────────────────────────────────

  /**
   * Mirrors SupabaseService.downloadFile()
   * Downloads a full object and returns it as a Buffer.
   * Used by: medical_document.service (manifest + v1 legacy docs), invoice-pdf.service.
   */
  async downloadFile(bucket: string, objectKey: string): Promise<Buffer> {
    let response;
    try {
      response = await this.client.send(
        new GetObjectCommand({ Bucket: bucket, Key: objectKey }),
      );
    } catch (e: any) {
      // The row exists but its file is gone from storage: a clear 404, not a 500.
      if (e?.name === 'NoSuchKey' || e?.$metadata?.httpStatusCode === 404) {
        throw new NotFoundException('The file of this document is missing from storage');
      }
      throw e;
    }

    const stream = response.Body as Readable;
    return new Promise<Buffer>((resolve, reject) => {
      const chunks: Buffer[] = [];
      stream.on('data', (chunk: Buffer) => chunks.push(Buffer.from(chunk)));
      stream.on('end', () => resolve(Buffer.concat(chunks)));
      stream.on('error', reject);
    });
  }

  /** Streams an object without buffering it (large public downloads, e.g. the app APK). */
  async openReadStream(bucket: string, objectKey: string): Promise<{ stream: Readable; size: number }> {
    try {
      const response = await this.client.send(new GetObjectCommand({ Bucket: bucket, Key: objectKey }));
      return { stream: response.Body as Readable, size: Number(response.ContentLength ?? 0) };
    } catch (e: any) {
      if (e?.name === 'NoSuchKey' || e?.$metadata?.httpStatusCode === 404) {
        throw new NotFoundException('The file is missing from storage');
      }
      throw e;
    }
  }

  /**
   * Mirrors SupabaseService.downloadFileRange()
   * Downloads a specific byte range using HTTP Range requests.
   * Critical for chunked v2 medical document streaming — only fetches the
   * chunks overlapping the requested range, not the whole file.
   */
  async downloadFileRange(
    bucket: string,
    objectKey: string,
    start: number,
    end: number,
  ): Promise<Buffer> {
    let response;
    try {
      response = await this.client.send(
        new GetObjectCommand({
          Bucket: bucket,
          Key: objectKey,
          Range: `bytes=${start}-${end}`,
        }),
      );
    } catch (e: any) {
      if (e?.name === 'NoSuchKey' || e?.$metadata?.httpStatusCode === 404) {
        throw new NotFoundException('The file of this document is missing from storage');
      }
      throw e;
    }

    const stream = response.Body as Readable;
    return new Promise<Buffer>((resolve, reject) => {
      const chunks: Buffer[] = [];
      stream.on('data', (chunk: Buffer) => chunks.push(Buffer.from(chunk)));
      stream.on('end', () => resolve(Buffer.concat(chunks)));
      stream.on('error', reject);
    });
  }

  /**
   * Mirrors SupabaseService.downloadFromUrl()
   * Parses a storage URL to extract bucket + key, then downloads the file.
   * Used by: invoice-pdf.service (decrypt invoice PDF).
   */
  async downloadFromUrl(url: string): Promise<Buffer> {
    if (!url) throw new Error('URL is required');

    const base = this.publicBaseUrl;

    // 1. Handle our new SeaweedFS / S3 URLs
    if (url.startsWith(base)) {
      const withoutBase = url.slice(base.length).replace(/^\//, '');
      const slashIdx = withoutBase.indexOf('/');
      if (slashIdx === -1) {
        throw new Error(`Cannot parse bucket/key from URL: ${url}`);
      }
      const bucket = withoutBase.slice(0, slashIdx);
      const objectKey = withoutBase.slice(slashIdx + 1).split('?')[0];
      return this.downloadFile(bucket, objectKey);
    }

    // 2. Handle old Supabase URLs gracefully
    const supabaseMarkers = [
      '/storage/v1/object/public/',
      '/storage/v1/object/sign/',
    ];
    for (const marker of supabaseMarkers) {
      const idx = url.indexOf(marker);
      if (idx !== -1) {
        const afterMarker = url.slice(idx + marker.length);
        const slashIdx = afterMarker.indexOf('/');
        if (slashIdx !== -1) {
          const bucket = afterMarker.slice(0, slashIdx);
          const objectKey = afterMarker.slice(slashIdx + 1).split('?')[0];
          return this.downloadFile(bucket, objectKey);
        }
      }
    }

    throw new Error(
      `URL does not match STORAGE_PUBLIC_BASE_URL ("${base}") and is not a valid Supabase URL: ${url}`,
    );
  }

  // ─── Delete ───────────────────────────────────────────────────────────────

  /**
   * Mirrors SupabaseService.deleteExactFile()
   * Deletes an object by exact key.
   */
  async deleteExactFile(bucket: string, objectKey: string): Promise<void> {
    await this.client.send(
      new DeleteObjectCommand({ Bucket: bucket, Key: objectKey }),
    );
    this.logger.log(`Deleted file "${objectKey}" from bucket "${bucket}" ✓`);
  }

  /**
   * Mirrors SupabaseService.deleteFromUrl()
   * Parses a public URL to extract the key, then deletes the object.
   * Used by: billing.service (delete old invoice PDF on void/refund).
   */
  async deleteFromUrl(bucket: string, url: string): Promise<void> {
    const objectKey = this.extractObjectKeyFromUrl(bucket, url);
    if (!objectKey) {
      this.logger.warn(`Cannot delete from URL: could not extract key from "${url}"`);
      return;
    }
    await this.deleteExactFile(bucket, objectKey).catch((err) => {
      throw new Error(`Failed to delete from URL "${url}": ${err.message}`);
    });
  }
}
