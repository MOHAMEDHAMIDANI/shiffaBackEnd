import { Global, Module } from '@nestjs/common';

export const PDF_LOGO_CACHE = 'PDF_LOGO_CACHE';

/**
 * Global module that provides a single shared in-memory logo cache
 * used by all four PDF-generating services.
 *
 * Sharing one cache means a given logo URL is fetched at most once
 * across prescription, ancillary-order, letter, and report PDFs.
 *
 * To invalidate (e.g. after a clinic updates its logo), restart the
 * server process — an intentional simplicity/performance tradeoff.
 */
@Global()
@Module({
  providers: [
    {
      provide: PDF_LOGO_CACHE,
      useValue: new Map<string, Buffer>(),
    },
  ],
  exports: [PDF_LOGO_CACHE],
})
export class PdfThemeModule {}
