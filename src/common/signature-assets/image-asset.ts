import { BadRequestException } from '@nestjs/common';

/**
 * Signature / stamp images (doctor signature + stamp, facility stamp). They
 * live in a private bucket and are only read server-side to draw signed PDFs
 * (or streamed back to their owner for preview).
 */
export const SIGNATURE_ASSET_BUCKET = 'medoc';
export const SIGNATURE_ASSET_MAX_BYTES = 2 * 1024 * 1024;
const MIME: Record<string, string> = { 'image/png': 'png', 'image/jpeg': 'jpg', 'image/webp': 'webp' };

/** Checks size, declared type and the actual bytes; returns the file extension. */
export function validateSignatureImage(file: Express.Multer.File | undefined): string {
  if (!file?.buffer?.length) throw new BadRequestException('No file');
  if (file.size > SIGNATURE_ASSET_MAX_BYTES) throw new BadRequestException('Image too large (2 MB max)');
  const ext = MIME[file.mimetype];
  if (!ext) throw new BadRequestException('Use a PNG, JPEG or WEBP image');
  if (!looksLikeImage(file.buffer, ext)) throw new BadRequestException('The file is not a valid image');
  return ext;
}

/** Content type of a stored key, from its extension. */
export function mimeOfKey(key: string): string {
  const ext = key.split('.').pop();
  return ext === 'png' ? 'image/png' : ext === 'webp' ? 'image/webp' : 'image/jpeg';
}

/** Magic-number check: the declared type must match the bytes. */
function looksLikeImage(buf: Buffer, ext: string): boolean {
  if (ext === 'png') return buf.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]));
  if (ext === 'jpg') return buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff;
  if (ext === 'webp') return buf.subarray(0, 4).toString('ascii') === 'RIFF' && buf.subarray(8, 12).toString('ascii') === 'WEBP';
  return false;
}
