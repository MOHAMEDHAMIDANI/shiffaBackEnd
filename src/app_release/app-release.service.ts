import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { createHash, randomUUID } from 'crypto';
import { createReadStream, promises as fs } from 'fs';
import { Readable } from 'stream';
import { Repository } from 'typeorm';
import { StorageService } from 'src/storage/storage.service';
import { AppReleaseEntity } from './app-release.entity';

export const APP_RELEASE_BUCKET = 'releases';
export const APP_RELEASE_MAX_BYTES = 250 * 1024 * 1024;

export interface CreateReleaseInput {
  versionName: string;
  versionCode: number | string;
  minSupportedVersionCode?: number | string;
  notes?: unknown;
}

type UploadedApk = { path?: string; size?: number; buffer?: Buffer };

/** An APK is a ZIP file: it starts with the local file header "PK\x03\x04". */
export function looksLikeApk(head: Buffer): boolean {
  return (
    head.length >= 4 && head[0] === 0x50 && head[1] === 0x4b && head[2] === 0x03 && head[3] === 0x04
  );
}

/** Keeps only fr / en / ar strings; a plain string becomes the French note. */
export function cleanNotes(raw: unknown): Record<string, string> {
  let obj: any = raw;
  if (typeof raw === 'string') {
    try {
      obj = JSON.parse(raw);
    } catch {
      obj = { fr: raw };
    }
  }
  const out: Record<string, string> = {};
  for (const lang of ['fr', 'en', 'ar']) {
    const v = obj?.[lang];
    if (typeof v === 'string' && v.trim()) out[lang] = v.trim().slice(0, 4000);
  }
  return out;
}

export function toPublicRelease(r: AppReleaseEntity) {
  return {
    id: r.id,
    platform: r.platform,
    versionName: r.versionName,
    versionCode: r.versionCode,
    minSupportedVersionCode: r.minSupportedVersionCode,
    notes: r.notes ?? {},
    sizeBytes: Number(r.sizeBytes),
    sha256: r.sha256,
    createdAt: r.createdAt,
    downloadUrl: `/public/app/download/${r.id}`,
  };
}

function badVersion(message: string) {
  return new BadRequestException({ code: 'APP_RELEASE_BAD_VERSION', message });
}

@Injectable()
export class AppReleaseService {
  constructor(
    @InjectRepository(AppReleaseEntity) private readonly repo: Repository<AppReleaseEntity>,
    private readonly storage: StorageService,
  ) {}

  private toAdmin(r: AppReleaseEntity) {
    return { ...toPublicRelease(r), isActive: r.isActive, downloadCount: r.downloadCount };
  }

  async list() {
    const rows = await this.repo.find({ order: { versionCode: 'DESC', createdAt: 'DESC' } });
    return rows.map((r) => this.toAdmin(r));
  }

  /** Newest active build, or null when nothing was uploaded yet. */
  async latest(platform = 'android') {
    const r = await this.repo.findOne({
      where: { platform, isActive: true },
      order: { versionCode: 'DESC', createdAt: 'DESC' },
    });
    return r ? toPublicRelease(r) : null;
  }

  async create(file: UploadedApk | undefined, input: CreateReleaseInput, userId?: string) {
    if (!file) {
      throw new BadRequestException({ code: 'APP_RELEASE_FILE_REQUIRED', message: 'APK file required' });
    }
    try {
      const versionName = String(input.versionName ?? '').trim();
      const versionCode = Number(input.versionCode);
      const minCode = Number(input.minSupportedVersionCode ?? 0) || 0;
      if (!/^\d+(\.\d+){0,3}$/.test(versionName)) throw badVersion('Version name like 1.2.0');
      if (!Number.isInteger(versionCode) || versionCode < 1) {
        throw badVersion('Version code must be a positive integer');
      }
      if (!Number.isInteger(minCode) || minCode < 0 || minCode > versionCode) {
        throw badVersion('Minimum supported version must be <= version code');
      }
      const exists = await this.repo.findOne({ where: { platform: 'android', versionCode } });
      if (exists) {
        throw new BadRequestException({
          code: 'APP_RELEASE_DUPLICATE',
          message: 'This version code was already uploaded',
        });
      }

      if (!looksLikeApk(await this.readHead(file))) {
        throw new BadRequestException({ code: 'APP_RELEASE_NOT_APK', message: 'The file is not an Android APK' });
      }

      const sha256 = await this.hash(file);
      const key = `android/shiffa-${versionName}-${versionCode}-${randomUUID().slice(0, 8)}.apk`;
      const stream = file.path ? createReadStream(file.path) : Readable.from(file.buffer!);
      const { bytes } = await this.storage.uploadExactStream(
        APP_RELEASE_BUCKET,
        key,
        stream,
        'application/vnd.android.package-archive',
      );

      const saved = await this.repo.save(
        this.repo.create({
          platform: 'android',
          versionName,
          versionCode,
          minSupportedVersionCode: minCode,
          notes: cleanNotes(input.notes),
          fileKey: key,
          sizeBytes: String(bytes),
          sha256,
          isActive: true,
          createdBy: userId ?? null,
        }),
      );
      return this.toAdmin(saved);
    } finally {
      if (file.path) await fs.unlink(file.path).catch(() => undefined);
    }
  }

  async update(id: string, body: { isActive?: boolean; minSupportedVersionCode?: number; notes?: unknown }) {
    const r = await this.repo.findOne({ where: { id } });
    if (!r) throw new NotFoundException();
    if (typeof body.isActive === 'boolean') r.isActive = body.isActive;
    if (body.minSupportedVersionCode !== undefined) {
      const m = Number(body.minSupportedVersionCode);
      if (!Number.isInteger(m) || m < 0 || m > r.versionCode) throw badVersion('Invalid minimum version');
      r.minSupportedVersionCode = m;
    }
    if (body.notes !== undefined) r.notes = cleanNotes(body.notes);
    return this.toAdmin(await this.repo.save(r));
  }

  async remove(id: string) {
    const r = await this.repo.findOne({ where: { id } });
    if (!r) throw new NotFoundException();
    await this.storage.deleteExactFile(APP_RELEASE_BUCKET, r.fileKey).catch(() => undefined);
    await this.repo.delete({ id });
    return { ok: true };
  }

  /** An active release and a stream of its bytes, for the public download. */
  async download(id: string) {
    const r = await this.repo.findOne({ where: { id, isActive: true } });
    if (!r) throw new NotFoundException();
    const { stream, size } = await this.storage.openReadStream(APP_RELEASE_BUCKET, r.fileKey);
    await this.repo.increment({ id }, 'downloadCount', 1).catch(() => undefined);
    return { release: r, stream, size: size || Number(r.sizeBytes) };
  }

  private async readHead(file: UploadedApk): Promise<Buffer> {
    if (file.buffer) return file.buffer.subarray(0, 4);
    const fh = await fs.open(file.path!, 'r');
    try {
      const b = Buffer.alloc(4);
      await fh.read(b, 0, 4, 0);
      return b;
    } finally {
      await fh.close();
    }
  }

  private hash(file: UploadedApk): Promise<string> {
    const h = createHash('sha256');
    if (file.buffer) return Promise.resolve(h.update(file.buffer).digest('hex'));
    return new Promise((resolve, reject) => {
      createReadStream(file.path!)
        .on('data', (c) => h.update(c))
        .on('end', () => resolve(h.digest('hex')))
        .on('error', reject);
    });
  }
}
