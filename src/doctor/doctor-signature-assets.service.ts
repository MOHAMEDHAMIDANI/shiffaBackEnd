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
import {
  SIGNATURE_ASSET_BUCKET,
  mimeOfKey,
  validateSignatureImage,
} from 'src/common/signature-assets/image-asset';

export type SignatureAssetKind = 'signature' | 'stamp';
const BUCKET = SIGNATURE_ASSET_BUCKET;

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
    const ext = validateSignatureImage(file);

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
    return { buffer, mime: mimeOfKey(key) };
  }
}
