import {
  BadRequestException,
  ForbiddenException,
  Injectable,
  Logger,
  NotFoundException,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { DoctorEntity } from './entity/doctor.entity';
import { StorageService } from 'src/storage/storage.service';

export type SignatureAssetKind = 'signature' | 'stamp';
const BUCKET = 'medoc';
const MAX_BYTES = 2 * 1024 * 1024;
const MIME: Record<string, string> = { 'image/png': 'png', 'image/jpeg': 'jpg', 'image/webp': 'webp' };

/**
 * A doctor's handwritten signature and stamp images. Only the doctor manages
 * them; they are stored in a private bucket and only read server-side when a
 * signed PDF is generated (or streamed back to the doctor for preview).
 */
@Injectable()
export class DoctorSignatureAssetsService {
  private readonly logger = new Logger(DoctorSignatureAssetsService.name);

  constructor(
    @InjectRepository(DoctorEntity)
    private readonly doctorRepo: Repository<DoctorEntity>,
    private readonly storage: StorageService,
  ) {}

  private column(kind: SignatureAssetKind): 'signatureImageKey' | 'stampImageKey' {
    if (kind === 'signature') return 'signatureImageKey';
    if (kind === 'stamp') return 'stampImageKey';
    throw new BadRequestException('kind must be "signature" or "stamp"');
  }

  async doctorForUser(userId: string): Promise<DoctorEntity> {
    const doctor = await this.doctorRepo
      .createQueryBuilder('d')
      .addSelect(['d.signatureImageKey', 'd.stampImageKey'])
      .where('d.userId = :userId', { userId })
      .getOne();
    if (!doctor) throw new ForbiddenException('Only doctors have a signature and a stamp');
    return doctor;
  }

  async status(userId: string) {
    const d = await this.doctorForUser(userId);
    return { signature: !!d.signatureImageKey, stamp: !!d.stampImageKey };
  }

  async upload(userId: string, kind: SignatureAssetKind, file: Express.Multer.File) {
    const col = this.column(kind);
    if (!file?.buffer?.length) throw new BadRequestException('No file');
    if (file.size > MAX_BYTES) throw new BadRequestException('Image too large (2 MB max)');
    const ext = MIME[file.mimetype];
    if (!ext) throw new BadRequestException('Use a PNG, JPEG or WEBP image');
    if (!this.looksLikeImage(file.buffer, ext)) {
      throw new BadRequestException('The file is not a valid image');
    }

    const doctor = await this.doctorForUser(userId);
    const key = `doctor-assets/${doctor.id}/${kind}-${Date.now()}.${ext}`;
    await this.storage.uploadExactBuffer(BUCKET, key, file.buffer, file.mimetype);
    const previous = doctor[col];
    await this.doctorRepo.update(doctor.id, { [col]: key } as any);
    if (previous) {
      await this.storage.deleteExactFile(BUCKET, previous).catch((e) =>
        this.logger.warn(`Could not delete old ${kind} image: ${e.message}`),
      );
    }
    return this.status(userId);
  }

  async remove(userId: string, kind: SignatureAssetKind) {
    const col = this.column(kind);
    const doctor = await this.doctorForUser(userId);
    const previous = doctor[col];
    await this.doctorRepo.update(doctor.id, { [col]: null } as any);
    if (previous) await this.storage.deleteExactFile(BUCKET, previous).catch(() => undefined);
    return this.status(userId);
  }

  async readOwn(userId: string, kind: SignatureAssetKind): Promise<{ buffer: Buffer; mime: string }> {
    const doctor = await this.doctorForUser(userId);
    return this.readForDoctorEntity(doctor, kind);
  }

  /** Server-side use (PDF generation). Returns null when the doctor has no image. */
  async readForDoctor(doctorId: string, kind: SignatureAssetKind): Promise<Buffer | null> {
    const doctor = await this.doctorRepo
      .createQueryBuilder('d')
      .addSelect(['d.signatureImageKey', 'd.stampImageKey'])
      .where('d.id = :doctorId', { doctorId })
      .getOne();
    if (!doctor) return null;
    try {
      return (await this.readForDoctorEntity(doctor, kind)).buffer;
    } catch {
      return null;
    }
  }

  private async readForDoctorEntity(doctor: DoctorEntity, kind: SignatureAssetKind) {
    const key = doctor[this.column(kind)];
    if (!key) throw new NotFoundException(`No ${kind} image`);
    const buffer = await this.storage.downloadFile(BUCKET, key);
    const ext = key.split('.').pop();
    const mime = ext === 'png' ? 'image/png' : ext === 'webp' ? 'image/webp' : 'image/jpeg';
    return { buffer, mime };
  }

  /** Magic-number check: the declared type must match the bytes. */
  private looksLikeImage(buf: Buffer, ext: string): boolean {
    if (ext === 'png') return buf.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]));
    if (ext === 'jpg') return buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff;
    if (ext === 'webp') return buf.subarray(0, 4).toString('ascii') === 'RIFF' && buf.subarray(8, 12).toString('ascii') === 'WEBP';
    return false;
  }
}
