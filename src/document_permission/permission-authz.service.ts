import { ForbiddenException, Injectable } from '@nestjs/common';
import { DataSource, In } from 'typeorm';
import { MedicalDocumentEntity } from 'src/medical_document/entity/medical_document.entity';

export interface Caller {
  sub: string;
  role?: string;
  activeRole?: string;
}

/**
 * Who may act on documents / permission requests.
 *
 * A document is "controlled" by:
 *   - its patient (document.userId) when the patient has an account, or
 *   - the managers of the clinic that owns it when the patient has no
 *     account (guest record) — they act as the record custodian.
 * Platform admins can always act.
 */
@Injectable()
export class PermissionAuthzService {
  constructor(private readonly dataSource: DataSource) {}

  isPlatformAdmin(caller?: Caller): boolean {
    return ['ADMIN', 'SUPER_ADMIN'].includes(caller?.role ?? '');
  }

  /** Clinic ids the caller manages (owner, facility owner, CLINIC_ADMIN staff). */
  async managedClinicIds(userId: string): Promise<Set<string>> {
    const rows: { clinic_id: string }[] = await this.dataSource.query(
      `SELECT clinic_id FROM clinic_staff WHERE user_id = $1 AND status = 'ACTIVE' AND role = 'CLINIC_ADMIN'
       UNION SELECT clinic_id FROM facility_ownership WHERE user_id = $1
       UNION SELECT c.id AS clinic_id FROM clinic c JOIN clinic_owner co ON co.id = c.owner_id WHERE co.user_id = $1`,
      [userId],
    );
    return new Set(rows.map((r) => r.clinic_id).filter(Boolean));
  }

  async loadDocuments(ids: string[]): Promise<MedicalDocumentEntity[]> {
    if (!ids?.length) return [];
    return this.dataSource.getRepository(MedicalDocumentEntity).find({
      where: { id: In(ids) },
      relations: ['branch'],
    });
  }

  /** True if the caller controls every one of these documents. */
  async controlsDocuments(caller: Caller, documentIds: string[]): Promise<boolean> {
    if (this.isPlatformAdmin(caller)) return true;
    const docs = await this.loadDocuments(documentIds);
    if (!docs.length || docs.length !== new Set(documentIds).size) return false;
    let managed: Set<string> | null = null;
    for (const doc of docs) {
      if (doc.userId && doc.userId === caller.sub) continue;
      if (!doc.userId) {
        managed ??= await this.managedClinicIds(caller.sub);
        const clinicId = (doc as any).branch?.clinicId;
        if (clinicId && managed.has(clinicId)) continue;
        // Uploader of a guest-patient document (e.g. a standalone doctor) is its custodian.
        if (doc.uploaderId === caller.sub) continue;
      }
      return false;
    }
    return true;
  }

  async assertControlsDocuments(caller: Caller, documentIds: string[]): Promise<void> {
    if (!(await this.controlsDocuments(caller, documentIds))) {
      throw new ForbiddenException('Only the patient (or the record custodian) can do this');
    }
  }

  /**
   * The patient user id that owns these documents (null for guest records or
   * mixed sets). Used to fill permission_request.patientId server-side.
   */
  async patientUserIdFor(documentIds: string[]): Promise<string | null> {
    const docs = await this.loadDocuments(documentIds);
    const owners = new Set(docs.map((d) => d.userId).filter(Boolean));
    return owners.size === 1 ? [...owners][0]! : null;
  }

  /** Request ids (PENDING or not) the caller is entitled to answer. */
  async respondableRequestIds(callerId: string): Promise<string[]> {
    const rows: { id: string }[] = await this.dataSource.query(
      `SELECT r.id FROM permission_request r WHERE r."patientId" = $1
       UNION
       SELECT DISTINCT r.id
       FROM permission_request r
       JOIN medical_document d ON d.id = ANY (r."documentIds")
       JOIN clinic_branch cb ON cb.id = d.branch_id
       WHERE d.user_id IS NULL
         AND cb.clinic_id IN (
           SELECT clinic_id FROM clinic_staff WHERE user_id = $1 AND status = 'ACTIVE' AND role = 'CLINIC_ADMIN'
           UNION SELECT clinic_id FROM facility_ownership WHERE user_id = $1
           UNION SELECT c.id FROM clinic c JOIN clinic_owner co ON co.id = c.owner_id WHERE co.user_id = $1
         )`,
      [callerId],
    );
    return rows.map((r) => r.id);
  }
}
