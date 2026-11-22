import { Injectable, Logger, NotFoundException } from '@nestjs/common';
import { DataSource } from 'typeorm';
import { StorageService } from 'src/storage/storage.service';
import {
  SIGNATURE_ASSET_BUCKET,
  mimeOfKey,
  validateSignatureImage,
} from 'src/common/signature-assets/image-asset';
import { ClinicEntity } from './entity/clinic.entity';

/**
 * The facility stamp (cachet de l'établissement). Managed by the owner /
 * director; printed automatically on prescriptions signed in the facility.
 * An internal facility (or a hospital service) uses its parent's stamp.
 */
@Injectable()
export class FacilityStampService {
  private readonly logger = new Logger(FacilityStampService.name);

  constructor(
    private readonly dataSource: DataSource,
    private readonly storage: StorageService,
  ) {}

  /** clinic id of a clinic or branch id. */
  private async clinicIdOf(id: string): Promise<string> {
    const [row] = await this.dataSource.query(
      `SELECT id FROM clinic WHERE id = $1
        UNION ALL SELECT clinic_id FROM clinic_branch WHERE id = $1 LIMIT 1`,
      [id],
    );
    if (!row) throw new NotFoundException('Facility not found');
    return row.id;
  }

  private async keyRow(clinicId: string): Promise<{ id: string; key: string | null; parentId: string | null }> {
    const [row] = await this.dataSource.query(
      `SELECT id, stamp_image_key AS key, parent_clinic_id AS "parentId" FROM clinic WHERE id = $1`,
      [clinicId],
    );
    if (!row) throw new NotFoundException('Facility not found');
    return row;
  }

  async status(facilityId: string) {
    const row = await this.keyRow(await this.clinicIdOf(facilityId));
    const inherited = !row.key && row.parentId ? !!(await this.keyRow(row.parentId)).key : false;
    return { stamp: !!row.key, inherited };
  }

  async upload(facilityId: string, file: Express.Multer.File) {
    const ext = validateSignatureImage(file);
    const clinicId = await this.clinicIdOf(facilityId);
    const row = await this.keyRow(clinicId);
    const key = `facility-assets/${clinicId}/stamp-${Date.now()}.${ext}`;
    await this.storage.uploadExactBuffer(SIGNATURE_ASSET_BUCKET, key, file.buffer, file.mimetype);
    await this.dataSource.getRepository(ClinicEntity).update(clinicId, { stampImageKey: key } as any);
    if (row.key) {
      await this.storage
        .deleteExactFile(SIGNATURE_ASSET_BUCKET, row.key)
        .catch((e) => this.logger.warn(`Could not delete old facility stamp: ${e.message}`));
    }
    return this.status(clinicId);
  }

  async remove(facilityId: string) {
    const clinicId = await this.clinicIdOf(facilityId);
    const row = await this.keyRow(clinicId);
    await this.dataSource.getRepository(ClinicEntity).update(clinicId, { stampImageKey: null } as any);
    if (row.key) await this.storage.deleteExactFile(SIGNATURE_ASSET_BUCKET, row.key).catch(() => undefined);
    return this.status(clinicId);
  }

  /** For the owner's preview. */
  async read(facilityId: string): Promise<{ buffer: Buffer; mime: string }> {
    const found = await this.resolve(await this.clinicIdOf(facilityId));
    if (!found) throw new NotFoundException('No facility stamp');
    return found;
  }

  /**
   * Server-side (PDF): the stamp of a facility, else of its parent. Returns
   * the image + a SHA-256 of its storage key (bound into the signed payload).
   */
  async readForFacility(facilityId: string | null | undefined): Promise<{ buffer: Buffer; mime: string; key: string } | null> {
    if (!facilityId) return null;
    try {
      return await this.resolve(await this.clinicIdOf(facilityId));
    } catch {
      return null;
    }
  }

  private async resolve(clinicId: string) {
    let row = await this.keyRow(clinicId);
    if (!row.key && row.parentId) row = await this.keyRow(row.parentId);
    if (!row.key) return null;
    const buffer = await this.storage.downloadFile(SIGNATURE_ASSET_BUCKET, row.key);
    return { buffer, mime: mimeOfKey(row.key), key: row.key };
  }
}
