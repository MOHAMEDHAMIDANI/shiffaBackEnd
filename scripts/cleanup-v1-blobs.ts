import { NestFactory } from '@nestjs/core';
import { AppModule } from '../src/app.module';
import { MedicalDocumentRepository } from '../src/medical_document/medical_document.repository';
import { SupabaseService } from '../src/supabase/supabase.service';
import { LessThan } from 'typeorm';

/**
 * Run via: npm run db:cleanup-v1
 * 
 * This script identifies all MedicalDocuments that were migrated to v2 chunked
 * format more than 30 days ago (v1MigratedAt < 30 days ago). 
 * It deletes the legacy v1 .enc blobs from Supabase to free up space, 
 * and then nullifies the fileUrl to mark the cleanup complete.
 */
async function bootstrap() {
  const app = await NestFactory.createApplicationContext(AppModule);
  
  const docRepo = app.get(MedicalDocumentRepository);
  const supabase = app.get(SupabaseService);
  const logger = console;

  const retentionDays = 30;
  const cutoffDate = new Date(Date.now() - retentionDays * 24 * 60 * 60 * 1000);

  logger.log(`Scanning for v1 documents migrated before ${cutoffDate.toISOString()}...`);

  // We find documents where formatVersion is 2, v1MigratedAt < cutoffDate, and fileUrl is still populated.
  // We use the TypeORM repository underlying MedicalDocumentRepository.
  const repo = (docRepo as any).medicalDocumentRepository;
  
  const documents = await repo.find({
    where: {
      formatVersion: 2,
      v1MigratedAt: LessThan(cutoffDate),
    }
  });

  // Filter out those that already have an empty fileUrl (already cleaned up)
  const toCleanup = documents.filter((doc: any) => doc.fileUrl && doc.fileUrl.length > 0);

  logger.log(`Found ${toCleanup.length} legacy v1 blobs to clean up.`);

  let successCount = 0;
  let errorCount = 0;

  for (const doc of toCleanup) {
    try {
      // fileUrl contains the public URL or the path. deleteFromUrl handles it.
      await supabase.deleteFromUrl('medoc', doc.fileUrl);
      
      // Mark as cleaned up by emptying the legacy fileUrl
      await repo.update(doc.id, { fileUrl: '' });
      successCount++;
    } catch (e) {
      logger.error(`Failed to cleanup legacy blob for doc ${doc.id}: ${e.message}`);
      errorCount++;
    }
  }

  logger.log(`Cleanup finished. Success: ${successCount}, Errors: ${errorCount}`);

  await app.close();
  process.exit(0);
}

bootstrap();
