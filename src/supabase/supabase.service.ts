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
            this.configService.get<string>('SUPABASE_ANON_KEY'),
        );
    }
    async uploadFile(file: Express.Multer.File, prevoiusPath: string | null = null): Promise<{ message: string; path: string; publicUrl: string }> {
        const bucketName = 'profile'; // Ensure this bucket exists in Supabase
        const fileName = `${Date.now()}-${file.originalname}`;
        const filePath = `shiffa/${fileName}`; // Path within the bucket
        const parts = prevoiusPath.split('/storage/v1/object/public/' + bucketName + '/');
        const cleanPath = parts[1] ?? prevoiusPath; // fallback to raw value if already a path
        await this.supabase.storage.from(bucketName).remove([cleanPath]);
        if (prevoiusPath) {
            await this.supabase.storage.from(bucketName).remove([prevoiusPath]);
        }
        const { data, error } = await this.supabase.storage
            .from(bucketName)
            .upload(filePath, file.buffer, {
                contentType: file.mimetype,
                upsert: false,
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
            publicUrl: publicUrlData.publicUrl
        };
    }
}
