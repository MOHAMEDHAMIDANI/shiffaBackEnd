// src/supabase/supabase.service.ts
import { Injectable } from '@nestjs/common';
import { createClient, SupabaseClient } from '@supabase/supabase-js';
import { ConfigService } from '@nestjs/config';

@Injectable()
export class SupabaseService {
  public readonly supabase: SupabaseClient;

  constructor(private readonly configService: ConfigService) {
    this.supabase = createClient(
      this.configService.get<string>('SUPABASE_URL'),
      // Prefer service role key in backend to allow private buckets.
      this.configService.get<string>('SUPABASE_SERVICE_ROLE_KEY') ||
        this.configService.get<string>('SUPABASE_ANON_KEY'),
    );
  }

  public extractObjectPathFromPublicUrl(
    bucketName: string,
    url: string,
  ): string | null {
    // Expected patterns (Supabase Storage):
    // - .../storage/v1/object/public/<bucket>/<path>
    // - .../storage/v1/object/sign/<bucket>/<path>?token=...
    const markers = [
      `/storage/v1/object/public/${bucketName}/`,
      `/storage/v1/object/sign/${bucketName}/`,
    ];

    for (const marker of markers) {
      const idx = url.indexOf(marker);
      if (idx !== -1) {
        const start = idx + marker.length;
        const pathWithQuery = url.slice(start);
        return pathWithQuery.split('?')[0] || null;
      }
    }
    return null;
  }

  async deleteFromUrl(bucketName: string, publicUrl: string): Promise<void> {
    const cleanPath =
      this.extractObjectPathFromPublicUrl(bucketName, publicUrl) || publicUrl;
    try {
      await this.supabase.storage.from(bucketName).remove([cleanPath]);
    } catch (error) {
      throw new Error(`Failed to remove file: ${error.message}`);
    }
  }

  async uploadFile(
    file: Express.Multer.File,
    options?: {
      bucket: 'profile' | 'invoice' | 'medoc' | string;
      folder?: string; // e.g. "profile", "invoice", "medoc"
      previousPublicUrl?: string | null;
      upsert?: boolean;
    },
  ): Promise<{ message: string; path: string; publicUrl: string }> {
    const bucketName = options?.bucket ?? 'profile';
    const folder = (options?.folder ?? 'shiffa')
      .replace(/^\//, '')
      .replace(/\/$/, '');
    const upsert = options?.upsert ?? false;

    const safeOriginal = (file.originalname || 'file')
      .replace(/[^\w.\-() ]+/g, '_')
      .slice(0, 180);
    const fileName = `${Date.now()}-${safeOriginal}`;
    const filePath = `${folder}/${fileName}`;

    // Delete previous file if one exists (best-effort)
    if (options?.previousPublicUrl) {
      const cleanPath =
        this.extractObjectPathFromPublicUrl(
          bucketName,
          options.previousPublicUrl,
        ) || options.previousPublicUrl;
      try {
        await this.supabase.storage.from(bucketName).remove([cleanPath]);
      } catch (error) {
        throw new Error(`Failed to remove previous file: ${error.message}`);
      }
    }

    const { data, error } = await this.supabase.storage
      .from(bucketName)
      .upload(filePath, file.buffer, {
        contentType: file.mimetype,
        upsert,
      });

    if (error) {
      throw new Error(`Upload failed: ${error.message}`);
    }

    const { data: publicUrlData } = this.supabase.storage
      .from(bucketName)
      .getPublicUrl(filePath);

    return {
      message: 'File uploaded successfully',
      path: data.path,
      publicUrl: publicUrlData.publicUrl,
    };
  }

  /**
   * Delete an exact file path from a bucket.
   */
  async deleteExactFile(bucketName: string, objectKey: string): Promise<void> {
    const { error } = await this.supabase.storage
      .from(bucketName)
      .remove([objectKey]);
    if (error) {
      throw new Error(`Failed to remove file ${objectKey}: ${error.message}`);
    }
  }

  /**
   * Upload a raw Buffer to Supabase at an exact object key (no timestamp mangling).
   * This is required for medical documents where the DB stores the exact path.
   */
  async uploadExactBuffer(
    bucketName: string,
    objectKey: string,
    buffer: Buffer,
    contentType: string = 'application/octet-stream',
  ): Promise<{ message: string; path: string }> {
    // Use Uint8Array.from() to guarantee a clean, independent copy of
    // the bytes — Buffer.buffer.slice() can reference a shared backing
    // ArrayBuffer and corrupt the data when passed to fetch.
    const uint8 = new Uint8Array(buffer);

    const { data, error } = await this.supabase.storage
      .from(bucketName)
      .upload(objectKey, uint8, {
        contentType,
        upsert: true,
      });

    if (error) {
      throw new Error(`Upload exact buffer failed: ${error.message}`);
    }

    return {
      message: 'Buffer uploaded successfully',
      path: data.path,
    };
  }

  async downloadFile(bucketName: string, objectKey: string): Promise<Buffer> {
    const { data, error } = await this.supabase.storage
      .from(bucketName)
      .download(objectKey);
    if (error) {
      throw new Error(`Download failed: ${error.message}`);
    }

    // supabase-js returns a Blob in Node
    const arrayBuffer = await (data as any).arrayBuffer();
    return Buffer.from(arrayBuffer);
  }

  /**
   * Downloads a file given its public/signed URL by extracting the bucket and path.
   * This is more robust than direct axios/fetch because it uses the service role client.
   */
  async downloadFromUrl(url: string): Promise<Buffer> {
    if (!url) throw new Error('URL is required');

    try {
      // Handle cases where the URL might be encoded or have spaces
      const decodedUrl = decodeURIComponent(url);
      const urlObj = new URL(decodedUrl);
      const parts = urlObj.pathname.split('/');

      // Typical Supabase URL: /storage/v1/object/public/bucket/folder/file.ext
      // Parts: ["", "storage", "v1", "object", "public", "bucket", "folder", "file.ext"]
      const objectIdx = parts.indexOf('object');
      if (objectIdx === -1 || parts.length < objectIdx + 3) {
        throw new Error('Invalid Supabase Storage URL');
      }

      const bucketName = parts[objectIdx + 2];
      const objectKey = parts.slice(objectIdx + 3).join('/');

      return this.downloadFile(bucketName, objectKey);
    } catch (error) {
      throw new Error(`Failed to download from URL: ${error.message}`);
    }
  }

  /**
   * Downloads a specific byte range from a Supabase Storage object.
   *
   * Implementation: creates a short-lived signed URL (60 s) server-side only,
   * then issues an HTTP Range request against it. The signed URL is never
   * forwarded to the browser — access control stays in your backend.
   *
   * @param bucket  Supabase bucket name (e.g. 'medoc')
   * @param path    Object key within the bucket (e.g. 'medoc/abc.enc')
   * @param start   First byte to fetch (inclusive, 0-based)
   * @param end     Last byte to fetch (inclusive)
   */
  async downloadFileRange(
    bucket: string,
    path: string,
    start: number,
    end: number,
  ): Promise<Buffer> {
    // Generate a short-lived signed URL for server-side use only.
    const { data: signedData, error: signError } = await this.supabase.storage
      .from(bucket)
      .createSignedUrl(path, 60); // 60-second TTL — never reaches the browser

    if (signError || !signedData?.signedUrl) {
      throw new Error(
        `Failed to create signed URL for range download: ${signError?.message ?? 'unknown'}`,
      );
    }

    const response = await fetch(signedData.signedUrl, {
      headers: { Range: `bytes=${start}-${end}` },
    });

    // 206 = partial content (normal for Range requests).
    // 200 = some proxies strip the Range header and return the full object;
    //       still usable — we just got more data than needed but the caller
    //       will slice to the right window.
    if (!response.ok && response.status !== 206) {
      throw new Error(
        `Range download failed with status ${response.status} for ${bucket}/${path}`,
      );
    }

    return Buffer.from(await response.arrayBuffer());
  }
}
