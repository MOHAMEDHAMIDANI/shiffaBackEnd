// CommonJS module (no esModuleInterop here): require form
import sharp = require('sharp');

/** How big a shown picture needs to be (longest side / width, px). */
export const IMAGE_SIZES = {
  logo: { width: 512, height: 512 },
  avatar: { width: 512, height: 512 },
  banner: { width: 1920, height: 1920 },
} as const;
export type ImageKind = keyof typeof IMAGE_SIZES;

/** Formats re-encoded; anything else (SVG, GIF, PDF…) is kept as uploaded. */
const RASTER = /^image\/(jpeg|jpg|png|webp|heic|heif|avif|tiff)$/i;

/**
 * A photo as it should be served: turned upright (phone EXIF), no larger than
 * needed for `kind`, WebP. Returns null when the file is not a raster photo or
 * when re-encoding would not make it smaller (then the original is kept).
 */
export async function shrinkImage(
  buffer: Buffer,
  mimetype: string | undefined,
  kind: ImageKind,
): Promise<{ buffer: Buffer; mimetype: 'image/webp'; ext: 'webp' } | null> {
  if (!buffer?.length || !RASTER.test(mimetype || '')) return null;
  const { width, height } = IMAGE_SIZES[kind];
  try {
    const out = await sharp(buffer, { failOn: 'error' })
      .rotate()
      .resize({ width, height, fit: 'inside', withoutEnlargement: true })
      .webp({ quality: 80, effort: 4 })
      .toBuffer();
    return out.length < buffer.length ? { buffer: out, mimetype: 'image/webp', ext: 'webp' } : null;
  } catch {
    return null; // not a readable image: the caller keeps what was sent
  }
}

/** Same Multer file, shrunk when it helps (name and type follow the new format). */
export async function shrinkUpload(file: Express.Multer.File, kind: ImageKind): Promise<Express.Multer.File> {
  const s = await shrinkImage(file.buffer, file.mimetype, kind);
  if (!s) return file;
  const base = (file.originalname || 'image').replace(/\.[^.]+$/, '');
  return { ...file, buffer: s.buffer, mimetype: s.mimetype, size: s.buffer.length, originalname: `${base}.${s.ext}` };
}
