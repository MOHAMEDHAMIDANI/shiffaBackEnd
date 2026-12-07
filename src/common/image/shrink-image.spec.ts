import sharp = require('sharp');
import { shrinkImage, shrinkUpload } from './shrink-image';

const photo = (w: number, h: number) =>
  sharp({ create: { width: w, height: h, channels: 3, background: { r: 200, g: 120, b: 60 } } })
    .composite([{ input: Buffer.from(`<svg width="${w}" height="${h}"><circle cx="${w / 2}" cy="${h / 2}" r="${h / 3}" fill="#123"/></svg>`) }])
    .png()
    .toBuffer();

describe('shrinkImage', () => {
  it('turns a big photo into a WebP no larger than it is shown', async () => {
    const big = await photo(3000, 2000);
    const banner = await shrinkImage(big, 'image/png', 'banner');
    expect(banner?.mimetype).toBe('image/webp');
    expect((await sharp(banner!.buffer).metadata()).width).toBe(1920);
    const logo = await shrinkImage(big, 'image/png', 'logo');
    const m = await sharp(logo!.buffer).metadata();
    expect(Math.max(m.width!, m.height!)).toBe(512);
  });

  it('keeps SVG, unreadable files, and files it cannot make smaller', async () => {
    expect(await shrinkImage(Buffer.from('<svg/>'), 'image/svg+xml', 'logo')).toBeNull();
    expect(await shrinkImage(Buffer.from('nope'), 'image/png', 'logo')).toBeNull();
    const tiny = await sharp({ create: { width: 8, height: 8, channels: 3, background: '#fff' } }).webp().toBuffer();
    expect(await shrinkImage(tiny, 'image/webp', 'logo')).toBeNull();
  });

  it('renames the upload to .webp when it shrinks it', async () => {
    const big = await photo(2400, 1600);
    const f = await shrinkUpload({ buffer: big, mimetype: 'image/png', originalname: 'façade.PNG', size: big.length } as any, 'banner');
    expect(f.originalname).toBe('façade.webp');
    expect(f.mimetype).toBe('image/webp');
    expect(f.size).toBe(f.buffer.length);
  });
});
