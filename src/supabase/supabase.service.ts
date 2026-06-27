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
}
