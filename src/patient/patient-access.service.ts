import { Injectable, Logger, OnModuleInit } from '@nestjs/common';
import { DataSource } from 'typeorm';
import { getEffectiveStaffPermissions, holdsPermission } from 'src/common/permissions/staff-permission-catalog';
import { staff_permission } from 'src/common/enum/all.enum';

export type AccessScope = 'read' | 'contribute' | 'clinical' | 'write' | 'manage';

export interface UserAccessContext {
  sub: string;       // user id
  role?: string;
  activeRole?: string;
  activeFacilityId?: string;
  doctorId?: string;
}

/**
 * PatientAccessService — the single source of truth for the
 * "Whole Clinic Collaborative Model":
 *
 *   READ:       Any affiliated active staff/doctor of any clinic that has
 *               the patient can read that patient and their records.
 *
 *   CONTRIBUTE: Any affiliated active staff/doctor (document uploads, vitals,
 *               adding notes). Author is recorded on the entity.
 *
 *   CLINICAL:   Doctors of the patient's clinics, active treating doctors,
 *               or clinic managers (visits, prescriptions, letters, orders, record edits).
 *
 *   MANAGE:     Only CLINIC_ADMIN, facility_ownership, clinic_owner, ADMIN, SUPER_ADMIN.
 *
 * Patients may always read & contribute to their own data.
 */
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

@Injectable()
export class PatientAccessService implements OnModuleInit {
  private readonly logger = new Logger(PatientAccessService.name);

  constructor(private readonly dataSource: DataSource) {}

  /**
   * Loud startup probe: verify that all critical table columns exist and match expected types.
   * If a column name is wrong (e.g. is_active vs "isActive"), it fails loudly at boot.
   */
  async onModuleInit() {
    try {
      await this.dataSource.query(
        `SELECT id, "isActive" FROM patient_clinic LIMIT 0;
         SELECT id, "isActive" FROM patient_doctor LIMIT 0;
         SELECT id, "isActive" FROM doctor_branch_associations LIMIT 0;
         SELECT id, "isActive" FROM clinic_branch LIMIT 0;
         SELECT id, status, role FROM clinic_staff WHERE role = 'CLINIC_ADMIN' LIMIT 0;`,
      );
      this.logger.log('PatientAccessService schema verification succeeded.');
    } catch (e: any) {
      this.logger.error(
        `CRITICAL: PatientAccessService schema probe failed on startup: ${e.message}`,
        e.stack,
      );
    }
  }

  /**
   * True if the user is a platform-level admin.
   */
  isPlatformAdmin(user: UserAccessContext): boolean {
    return ['ADMIN', 'SUPER_ADMIN'].includes(user.role ?? '');
  }

  /**
   * True if the user is the patient (they have the same user_id).
   */
  async isOwnPatient(user: UserAccessContext, patientId: string): Promise<boolean> {
    const rows = await this.dataSource.query(
      `SELECT 1 FROM patient WHERE id = $1 AND user_id = $2 LIMIT 1`,
      [patientId, user.sub],
    );
    return rows?.length > 0;
  }

  /**
   * Resolve a branch ID or clinic ID to its canonical clinic_id.
   * Ensures callers passing branchId (from pickers) don't get 403.
   */
  async resolveToClinicId(clinicOrBranchId: string): Promise<string> {
    if (!clinicOrBranchId) return clinicOrBranchId;
    try {
      const rows = await this.dataSource.query(
        `SELECT clinic_id FROM clinic_branch WHERE id = $1 LIMIT 1`,
        [clinicOrBranchId],
      );
      if (rows?.[0]?.clinic_id) {
        return rows[0].clinic_id;
      }
    } catch {
      // not a branch id
    }
    return clinicOrBranchId;
  }

  /**
   * Split a facility reference into { clinicId, branchId }: the id may be a
   * branch (branchId set) or a clinic. Also returns the parent facility of an
   * internal department, whose team may work in it.
   */
  private async resolveScope(
    clinicOrBranchId: string,
  ): Promise<{ clinicId: string; branchId: string | null; parentId: string | null }> {
    const [row] = await this.dataSource.query(
      `SELECT b.id AS branch_id, b.clinic_id, c.parent_clinic_id
         FROM clinic_branch b JOIN clinic c ON c.id = b.clinic_id
        WHERE b.id = $1
       UNION ALL
       SELECT NULL, c.id, c.parent_clinic_id FROM clinic c WHERE c.id = $1
       LIMIT 1`,
      [clinicOrBranchId],
    );
    return {
      clinicId: row?.clinic_id ?? clinicOrBranchId,
      branchId: row?.branch_id ?? null,
      parentId: row?.parent_clinic_id ?? null,
    };
  }

  /**
   * True if the user works for the facility (or for the hospital it is a
   * department of): owner, active facility ownership, linked doctor, or active
   * staff. Staff assigned to one branch only reach THAT branch when a branch
   * id is given (branch-scoped staff); clinic-wide staff (no branch) reach all.
   */
  async isClinicAffiliate(user: UserAccessContext, clinicOrBranchId: string): Promise<boolean> {
    if (!user?.sub || !UUID_RE.test(String(clinicOrBranchId ?? ''))) return false;
    const scope = await this.resolveScope(clinicOrBranchId);
    const targets = [scope.clinicId, scope.parentId].filter(Boolean);
    const rows = await this.dataSource.query(
      `SELECT 1 FROM clinic_staff
        WHERE user_id = $1 AND clinic_id = ANY($2::uuid[]) AND status = 'ACTIVE'
          AND (branch_id IS NULL OR $3::uuid IS NULL OR branch_id = $3::uuid)
       UNION ALL
       SELECT 1 FROM facility_ownership
        WHERE user_id = $1 AND clinic_id = ANY($2::uuid[]) AND is_active = true
       UNION ALL
       SELECT 1 FROM clinic c JOIN clinic_owner co ON co.id = c.owner_id
        WHERE co.user_id = $1 AND c.id = ANY($2::uuid[])
       UNION ALL
       SELECT 1 FROM clinic c WHERE c.id = ANY($2::uuid[]) AND c.solo_doctor_user_id = $1
       UNION ALL
       SELECT 1 FROM doctor_branch_associations dba
         JOIN clinic_branch cb ON cb.id = dba.branch_id
         JOIN doctor d ON d.id = dba.doctor_id
        WHERE d.user_id = $1 AND cb.clinic_id = ANY($2::uuid[]) AND dba."isActive" = true
       LIMIT 1`,
      [user.sub, targets, scope.branchId],
    );
    return rows?.length > 0;
  }

  /**
   * True if the user is an active treating doctor for this patient.
   */
  async isTreatingDoctor(user: UserAccessContext, patientId: string): Promise<boolean> {
    const rows = await this.dataSource.query(
      `SELECT 1 FROM patient_doctor pd
       JOIN doctor d ON d.id = pd.doctor_id
       WHERE pd.patient_id = $1 AND d.user_id = $2 AND pd."isActive" = true
       LIMIT 1`,
      [patientId, user.sub],
    );
    return rows?.length > 0;
  }

  /**
   * True if the user is a doctor in any clinic that has access to this patient.
   */
  async isClinicDoctorForPatient(user: UserAccessContext, patientId: string): Promise<boolean> {
    const rows = await this.dataSource.query(
      `SELECT 1 FROM doctor_branch_associations dba
       JOIN clinic_branch cb ON cb.id = dba.branch_id
       JOIN doctor d ON d.id = dba.doctor_id
       WHERE d.user_id = $1
         AND dba."isActive" = true
         AND cb.clinic_id IN (
           SELECT DISTINCT cb2.clinic_id FROM (
             SELECT p.branch_id AS branch_id FROM patient p WHERE p.id = $2 AND p.branch_id IS NOT NULL
             UNION
             SELECT pc.branch_id FROM patient_clinic pc WHERE pc.patient_id = $2 AND pc."isActive" = true
           ) branches
           JOIN clinic_branch cb2 ON cb2.id = branches.branch_id
         )
       LIMIT 1`,
      [user.sub, patientId],
    );
    return rows?.length > 0;
  }

  /**
   * True if the user is a clinic manager (OWNER / ADMIN) for any clinic
   * that has access to this patient.
   */
  async isClinicManagerForPatient(user: UserAccessContext, patientId: string): Promise<boolean> {
    const rows = await this.dataSource.query(
      `SELECT 1 FROM (
         SELECT cb.clinic_id
         FROM patient p
         JOIN clinic_branch cb ON cb.id = p.branch_id
         WHERE p.id = $1
         UNION
         SELECT cb.clinic_id
         FROM patient_clinic pc
         JOIN clinic_branch cb ON cb.id = pc.branch_id
         WHERE pc.patient_id = $1 AND pc."isActive" = true
       ) patient_clinics
       WHERE EXISTS (
         SELECT 1 FROM clinic_staff
         WHERE user_id = $2 AND clinic_id = patient_clinics.clinic_id AND status = 'ACTIVE'
           AND role = 'CLINIC_ADMIN'
         UNION
         SELECT 1 FROM facility_ownership WHERE user_id = $2 AND clinic_id = patient_clinics.clinic_id
         UNION
         SELECT 1 FROM clinic
         WHERE owner_id IN (SELECT id FROM clinic_owner WHERE user_id = $2) AND id = patient_clinics.clinic_id
       )
       LIMIT 1`,
      [patientId, user.sub],
    );
    return rows?.length > 0;
  }

  /**
   * True if the user can READ the patient.
   * Allowed: platform admin, the patient themselves, or any affiliate of any
   * clinic the patient belongs to.
   */
  /**
   * Family access: the user holds an ACTIVE family_link to this patient with
   * at least `level` (VIEW < BOOK < MANAGE). Never grants clinical or manage
   * rights; only reading (VIEW) and contributing (MANAGE).
   */
  async hasFamilyAccess(
    user: UserAccessContext,
    patientId: string,
    level: 'VIEW' | 'BOOK' | 'MANAGE' = 'VIEW',
  ): Promise<boolean> {
    if (!user?.sub || !UUID_RE.test(String(patientId ?? ''))) return false;
    const allowed =
      level === 'MANAGE' ? ['MANAGE'] : level === 'BOOK' ? ['BOOK', 'MANAGE'] : ['VIEW', 'BOOK', 'MANAGE'];
    try {
      const rows = await this.dataSource.query(
        `SELECT 1 FROM family_link
          WHERE patient_id = $1 AND grantee_user_id = $2 AND status = 'ACTIVE'
            AND permission = ANY($3::text[])
            AND (expires_at IS NULL OR expires_at > now() OR kind = 'GUARDIAN')
          LIMIT 1`,
        [patientId, user.sub, allowed],
      );
      return rows?.length > 0;
    } catch (e: any) {
      // Table missing before the migration ran: no family access.
      this.logger.warn(`hasFamilyAccess failed: ${e.message}`);
      return false;
    }
  }

  async canReadPatient(user: UserAccessContext, patientId: string): Promise<boolean> {
    if (this.isPlatformAdmin(user)) return true;
    if (await this.canReadPatientCore(user, patientId)) return true;
    return this.hasFamilyAccess(user, patientId, 'VIEW');
  }

  /** Read access without family links (own patient, doctors, facility staff). */
  private async canReadPatientCore(user: UserAccessContext, patientId: string): Promise<boolean> {
    try {
      if (await this.isOwnPatient(user, patientId)) return true;
      // Treating / referred-to doctors (patient_doctor) can read even when the
      // patient isn't attached to one of their clinics (standalone practice,
      // "Mes patients" across branches, referrals).
      if (await this.isTreatingDoctor(user, patientId)) return true;

      // Gather all clinics the patient belongs to, and check affiliation
      const clinicRows = await this.dataSource.query(
        `SELECT DISTINCT cb.clinic_id FROM (
           SELECT p.branch_id AS branch_id FROM patient p WHERE p.id = $1 AND p.branch_id IS NOT NULL
           UNION
           SELECT pc.branch_id FROM patient_clinic pc WHERE pc.patient_id = $1 AND pc."isActive" = true
         ) branches
         JOIN clinic_branch cb ON cb.id = branches.branch_id`,
        [patientId],
      );

      for (const row of clinicRows ?? []) {
        if (await this.isClinicAffiliate(user, row.clinic_id)) return true;
      }
      return false;
    } catch (e: any) {
      this.logger.error(`canReadPatient error for user=${user.sub} patient=${patientId}: ${e.message}`, e.stack);
      return false;
    }
  }

  /**
   * True if the user can CONTRIBUTE (upload documents, add notes, record vitals).
   * Allowed: platform admin, the patient themselves, or any active affiliate of any
   * clinic the patient belongs to (reception staff, nurses, doctors).
   */
  async canContributePatient(user: UserAccessContext, patientId: string): Promise<boolean> {
    if (this.isPlatformAdmin(user)) return true;
    if (await this.canReadPatientCore(user, patientId)) return true;
    // A family member contributes (uploads, vitals) only with MANAGE.
    return this.hasFamilyAccess(user, patientId, 'MANAGE');
  }

  /**
   * True if the user can perform CLINICAL operations (visits, prescriptions, letters, orders, record edits).
   * Allowed: platform admin, active treating doctors, doctors affiliated with the patient's clinics,
   * or clinic managers.
   */
  async canClinicalPatient(user: UserAccessContext, patientId: string): Promise<boolean> {
    if (this.isPlatformAdmin(user)) return true;
    try {
      if (await this.isTreatingDoctor(user, patientId)) return true;
      if (await this.isClinicDoctorForPatient(user, patientId)) return true;
      if (await this.isClinicManagerForPatient(user, patientId)) return true;
      return false;
    } catch (e: any) {
      this.logger.error(`canClinicalPatient error for user=${user.sub} patient=${patientId}: ${e.message}`, e.stack);
      return false;
    }
  }

  /**
   * Backward-compatible alias: points to canClinicalPatient.
   */
  async canWritePatient(user: UserAccessContext, patientId: string): Promise<boolean> {
    return this.canClinicalPatient(user, patientId);
  }

  /**
   * True if the user can MANAGE (archive, restore, merge, unlink) a patient.
   * Allowed: platform admin, clinic managers.
   */
  async canManagePatient(user: UserAccessContext, patientId: string): Promise<boolean> {
    if (this.isPlatformAdmin(user)) return true;
    try {
      if (await this.isClinicManagerForPatient(user, patientId)) return true;
      return false;
    } catch (e: any) {
      this.logger.error(`canManagePatient error for user=${user.sub} patient=${patientId}: ${e.message}`, e.stack);
      return false;
    }
  }

  /**
   * True if the user may link a no-account (guest) patient to a user account
   * or create an account for them. Clinic managers always can; doctors who
   * treat the patient (or work in one of their clinics) can too, but only for
   * guest records — never re-point an already-linked patient.
   */
  async canLinkAccount(user: UserAccessContext, patientId: string): Promise<boolean> {
    if (await this.canManagePatient(user, patientId)) return true;
    try {
      const rows = await this.dataSource.query(
        `SELECT 1 FROM patient WHERE id = $1 AND user_id IS NULL LIMIT 1`,
        [patientId],
      );
      if (!rows?.length) return false;
      return this.canClinicalPatient(user, patientId);
    } catch (e: any) {
      this.logger.error(`canLinkAccount error for user=${user.sub} patient=${patientId}: ${e.message}`, e.stack);
      return false;
    }
  }

  /**
   * True if the user can read records of this patient.
   */
  async canReadPatientRecords(user: UserAccessContext, patientId: string): Promise<boolean> {
    return this.canReadPatient(user, patientId);
  }

  /**
   * True if the user can write records for this patient.
   */
  async canWritePatientRecords(user: UserAccessContext, patientId: string): Promise<boolean> {
    return this.canClinicalPatient(user, patientId);
  }

  /**
   * True if the user can manage a specific clinic (list patients, add staff, etc.)
   */
  async canManageClinic(user: UserAccessContext, clinicOrBranchId: string): Promise<boolean> {
    if (this.isPlatformAdmin(user)) return true;
    if (!user?.sub || !UUID_RE.test(String(clinicOrBranchId ?? ''))) return false;
    try {
      const scope = await this.resolveScope(clinicOrBranchId);
      const targets = [scope.clinicId, scope.parentId].filter(Boolean);
      const rows = await this.dataSource.query(
        `SELECT 1 FROM clinic_staff
          WHERE user_id = $1 AND clinic_id = ANY($2::uuid[]) AND status = 'ACTIVE'
            AND role = 'CLINIC_ADMIN'
            AND (branch_id IS NULL OR $3::uuid IS NULL OR branch_id = $3::uuid)
         UNION ALL
         SELECT 1 FROM facility_ownership
          WHERE user_id = $1 AND clinic_id = ANY($2::uuid[]) AND is_active = true
         UNION ALL
         SELECT 1 FROM clinic c JOIN clinic_owner co ON co.id = c.owner_id
          WHERE co.user_id = $1 AND c.id = ANY($2::uuid[])
         UNION ALL
         SELECT 1 FROM clinic c WHERE c.id = ANY($2::uuid[]) AND c.solo_doctor_user_id = $1
         LIMIT 1`,
        [user.sub, targets, scope.branchId],
      );
      return rows?.length > 0;
    } catch (e: any) {
      this.logger.error(`canManageClinic error for user=${user.sub} clinic=${clinicOrBranchId}: ${e.message}`, e.stack);
      return false;
    }
  }

  /**
   * True if the user can access (read patients of) this clinic.
   * Allowed: platform admin or any affiliate. Supports branchId or clinicId.
   */
  async canAccessClinic(user: UserAccessContext, clinicOrBranchId: string): Promise<boolean> {
    if (this.isPlatformAdmin(user)) return true;
    if (!clinicOrBranchId) return false;
    try {
      return await this.isClinicAffiliate(user, clinicOrBranchId);
    } catch (e: any) {
      this.logger.error(`canAccessClinic error for user=${user.sub} clinic=${clinicOrBranchId}: ${e.message}`);
      return false;
    }
  }

  /**
   * True if the user can access records of a specific doctor's patient list.
   * Allowed: platform admin, the doctor themselves, or affiliated clinic managers.
   */
  async canAccessDoctorPatients(user: UserAccessContext, doctorId: string): Promise<boolean> {
    if (this.isPlatformAdmin(user)) return true;
    try {
      // The doctor themselves
      const isDoctor = await this.dataSource.query(
        `SELECT 1 FROM doctor WHERE id = $1 AND user_id = $2 LIMIT 1`,
        [doctorId, user.sub],
      );
      if (isDoctor?.length > 0) return true;

      // Clinic manager for any clinic this doctor works in
      const rows = await this.dataSource.query(
        `SELECT DISTINCT cb.clinic_id FROM doctor_branch_associations dba
         JOIN clinic_branch cb ON cb.id = dba.branch_id
         WHERE dba.doctor_id = $1 AND dba."isActive" = true`,
        [doctorId],
      );
      for (const row of rows ?? []) {
        if (await this.canManageClinic(user, row.clinic_id)) return true;
      }
      return false;
    } catch (e: any) {
      this.logger.error(`canAccessDoctorPatients error: ${e.message}`, e.stack);
      return false;
    }
  }

  /**
   * Resolve a patient ID from a user ID.
   */
  async resolvePatientFromUser(userId: string): Promise<string | null> {
    try {
      const rows = await this.dataSource.query(
        `SELECT id FROM patient WHERE user_id = $1 LIMIT 1`,
        [userId],
      );
      return rows?.[0]?.id ?? null;
    } catch {
      return null;
    }
  }

  /**
   * Resolve the patient ID from a medical record ID.
   * Falls back to user_id lookup if patient_id is null (legacy records).
   */
  async resolvePatientFromRecord(recordId: string): Promise<string | null> {
    try {
      const rows = await this.dataSource.query(
        `SELECT patient_id, user_id FROM medical_record WHERE id = $1 LIMIT 1`,
        [recordId],
      );
      if (rows?.[0]?.patient_id) return rows[0].patient_id;
      if (rows?.[0]?.user_id) return this.resolvePatientFromUser(rows[0].user_id);
      return null;
    } catch {
      return null;
    }
  }

  /**
   * Resolve the patient ID from a medical document ID.
   * Falls back to user_id lookup if patient_id is null (legacy documents).
   */
  async resolvePatientFromDocument(documentId: string): Promise<string | null> {
    try {
      const rows = await this.dataSource.query(
        `SELECT patient_id, user_id FROM medical_document WHERE id = $1 LIMIT 1`,
        [documentId],
      );
      if (rows?.[0]?.patient_id) return rows[0].patient_id;
      if (rows?.[0]?.user_id) return this.resolvePatientFromUser(rows[0].user_id);
      return null;
    } catch {
      return null;
    }
  }

  /**
   * Resolve the patient ID from a visit ID.
   */
  async resolvePatientFromVisit(visitId: string): Promise<string | null> {
    try {
      const rows = await this.dataSource.query(
        `SELECT patient_id FROM visit WHERE id = $1 LIMIT 1`,
        [visitId],
      );
      return rows?.[0]?.patient_id ?? null;
    } catch {
      return null;
    }
  }

  /**
   * Resolve the patient ID from a note ID.
   */
  async resolvePatientFromNote(noteId: string): Promise<string | null> {
    try {
      const rows = await this.dataSource.query(
        `SELECT patient_id, user_id FROM note WHERE id = $1 LIMIT 1`,
        [noteId],
      );
      if (rows?.[0]?.patient_id) return rows[0].patient_id;
      if (rows?.[0]?.user_id) return this.resolvePatientFromUser(rows[0].user_id);
      return null;
    } catch {
      return null;
    }
  }

  /**
   * Verify permissions to link a patient to a doctor + branch.
   * Allowed:
   *   - Platform admin
   *   - The patient themselves
   *   - The doctor themselves
   *   - Any active affiliate of the target branch's clinic (reception booking)
   * Also verifies that the doctor is actively associated with that branch.
   */
  async canLinkPatientWithDoctor(
    user: UserAccessContext,
    patientId: string,
    doctorId: string,
    branchId: string,
  ): Promise<boolean> {
    if (this.isPlatformAdmin(user)) return true;
    try {
      // 1. Verify doctor is actually actively associated with the branch
      const docBranch = await this.dataSource.query(
        `SELECT 1 FROM doctor_branch_associations
         WHERE doctor_id = $1 AND branch_id = $2 AND "isActive" = true
         LIMIT 1`,
        [doctorId, branchId],
      );
      if (!docBranch || docBranch.length === 0) {
        this.logger.warn(`Doctor ${doctorId} does not actively practice at branch ${branchId}`);
        return false;
      }

      // 2. Patient linking themselves
      if (await this.isOwnPatient(user, patientId)) return true;

      // 3. Doctor linking the patient
      const docUser = await this.dataSource.query(
        `SELECT 1 FROM doctor WHERE id = $1 AND user_id = $2 LIMIT 1`,
        [doctorId, user.sub],
      );
      if (docUser?.length > 0) return true;

      // 4. Active affiliate of the branch's clinic
      const clinicId = await this.resolveToClinicId(branchId);
      if (await this.isClinicAffiliate(user, clinicId)) return true;

      return false;
    } catch (e: any) {
      this.logger.error(`canLinkPatientWithDoctor error: ${e.message}`, e.stack);
      return false;
    }
  }

  /**
   * Resolve the patient ID from an ancillary order ID or accession number.
   */
  async resolvePatientFromOrder(orderIdOrAccession: string): Promise<string | null> {
    try {
      const isUuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(orderIdOrAccession);
      const rows = isUuid
        ? await this.dataSource.query(
            `SELECT patient_id FROM ancillary_order WHERE id = $1 LIMIT 1`,
            [orderIdOrAccession],
          )
        : await this.dataSource.query(
            `SELECT patient_id FROM ancillary_order WHERE accession_number = $1 OR external_qr_token = $1 OR qr_token = $1 LIMIT 1`,
            [orderIdOrAccession],
          );
      return rows?.[0]?.patient_id ?? null;
    } catch {
      return null;
    }
  }

  /**
   * Check if a user can access an order for a given scope ('read' | 'contribute' | 'clinical' | 'manage').
   */
  async canAccessOrder(
    user: UserAccessContext,
    orderIdOrAccession: string,
    scope: 'read' | 'contribute' | 'clinical' | 'manage' = 'read',
  ): Promise<boolean> {
    if (this.isPlatformAdmin(user)) return true;
    try {
      const isUuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(orderIdOrAccession);
      const rows = isUuid
        ? await this.dataSource.query(
            `SELECT id, patient_id, requester_id, clinic_id, ordering_clinic_id, destination_clinic_id 
             FROM ancillary_order 
             WHERE id = $1 LIMIT 1`,
            [orderIdOrAccession],
          )
        : await this.dataSource.query(
            `SELECT id, patient_id, requester_id, clinic_id, ordering_clinic_id, destination_clinic_id 
             FROM ancillary_order 
             WHERE accession_number = $1 OR external_qr_token = $1 OR qr_token = $1 LIMIT 1`,
            [orderIdOrAccession],
          );

      if (!rows || rows.length === 0) return false;
      const order = rows[0];

      // Requester always has read/clinical access to their own orders
      if (order.requester_id === user.sub) return true;

      // Patient self access
      if (order.patient_id) {
        if (await this.isOwnPatient(user, order.patient_id)) {
          if (scope === 'read' || scope === 'contribute') return true;
        }
        if (scope === 'read' && (await this.hasFamilyAccess(user, order.patient_id, 'VIEW'))) return true;
        if (scope === 'contribute' && (await this.hasFamilyAccess(user, order.patient_id, 'MANAGE'))) return true;
      }

      // Scoped checks on patient
      if (order.patient_id) {
        if (scope === 'read' && await this.canReadPatient(user, order.patient_id)) return true;
        if (scope === 'contribute' && await this.canContributePatient(user, order.patient_id)) return true;
        if (scope === 'clinical' && await this.canClinicalPatient(user, order.patient_id)) return true;
        if (scope === 'manage' && await this.canManagePatient(user, order.patient_id)) return true;
      }

      // Check clinic affiliations (ordering or originating clinic)
      const clinicIdsToCheck = [order.clinic_id, order.ordering_clinic_id, order.destination_clinic_id].filter(Boolean);
      for (const cid of clinicIdsToCheck) {
        if (await this.canAccessClinic(user, cid)) {
          if (scope === 'read' || scope === 'contribute') return true;
          if (scope === 'clinical') {
            const docRows = await this.dataSource.query(
              `SELECT 1 FROM doctor WHERE user_id = $1 LIMIT 1`,
              [user.sub],
            );
            if (docRows?.length > 0 || await this.canManageClinic(user, cid)) return true;
          }
          if (scope === 'manage' && await this.canManageClinic(user, cid)) return true;
        }
      }

      return false;
    } catch (e: any) {
      this.logger.error(`canAccessOrder error: ${e.message}`, e.stack);
      return false;
    }
  }

  // ── Imaging (RIS) ─────────────────────────────────────────────────────────

  /**
   * Who may act on an imaging order at the facility that performs it
   * (destination_clinic_id, or clinic_id for walk-ins):
   *
   *   'perform' : run the exam (check-in, start, complete, attach/upload images)
   *               owner/manager, or staff with MANAGE_IMAGING_ORDERS / PERFORM_IMAGING
   *               (legacy UPLOAD_IMAGING_RESULTS)
   *   'report'  : write/save a DRAFT report
   *               owner/manager, a doctor linked to the facility, or staff with REPORT_IMAGING
   *   'sign'    : finalize, addendum, critical alert. Like prescriptions and letters,
   *               reports are signed by DOCTORS only: a doctor actively linked to the
   *               facility. Staff (even a RADIOLOGIST without a doctor profile) and
   *               non-doctor owners cannot sign.
   *
   * The referring doctor (requester) never gets these rights through this check.
   */
  async canActOnImagingOrder(
    user: UserAccessContext,
    orderId: string,
    action: 'perform' | 'report' | 'sign',
  ): Promise<boolean> {
    if (this.isPlatformAdmin(user) && action !== 'sign') return true;
    try {
      const rows = await this.dataSource.query(
        `SELECT type, clinic_id, destination_clinic_id FROM ancillary_order WHERE id = $1 LIMIT 1`,
        [orderId],
      );
      const order = rows?.[0];
      if (!order || order.type !== 'RADIOLOGY') return false;
      const facilityId: string | null = order.destination_clinic_id || order.clinic_id;
      if (!facilityId) return false;
      return this.canActOnImagingFacility(user, facilityId, action);
    } catch (e: any) {
      this.logger.error(`canActOnImagingOrder error: ${e.message}`, e.stack);
      return false;
    }
  }

  /** A doctor's user id and the facilities they are actively linked to. */
  async getDoctorLinks(doctorId: string): Promise<{ userId: string | null; clinicIds: string[] }> {
    const rows: Array<{ user_id: string; clinic_id: string | null }> = await this.dataSource.query(
      `SELECT d.user_id, cb.clinic_id FROM doctor d
       LEFT JOIN doctor_branch_associations dba ON dba.doctor_id = d.id AND dba."isActive" = true
       LEFT JOIN clinic_branch cb ON cb.id = dba.branch_id
       WHERE d.id = $1
       UNION ALL
       SELECT d.user_id, pb.clinic_id FROM doctor d
       JOIN clinic_branch pb ON pb.id = d.primary_branch_id
       WHERE d.id = $1`,
      [doctorId],
    );
    return {
      userId: rows[0]?.user_id ?? null,
      clinicIds: [...new Set(rows.map((r) => r.clinic_id).filter((v): v is string => !!v))],
    };
  }

  /** The doctor id of `user` if they are actively linked to the facility, else null. */
  async getFacilityDoctorId(user: UserAccessContext, facilityId: string): Promise<string | null> {
    const clinicId = await this.resolveToClinicId(facilityId);
    const rows = await this.dataSource.query(
      `SELECT d.id FROM doctor_branch_associations dba
       JOIN clinic_branch cb ON cb.id = dba.branch_id
       JOIN doctor d ON d.id = dba.doctor_id
       WHERE d.user_id = $1 AND cb.clinic_id = $2 AND dba."isActive" = true
       LIMIT 1`,
      [user.sub, clinicId],
    );
    return rows?.[0]?.id ?? null;
  }

  /** Same rules as canActOnImagingOrder, for a facility (worklist, uploads, templates). */
  async canActOnImagingFacility(
    user: UserAccessContext,
    facilityId: string,
    action: 'perform' | 'report' | 'sign',
  ): Promise<boolean> {
    if (this.isPlatformAdmin(user) && action !== 'sign') return true;
    const clinicId = await this.resolveToClinicId(facilityId);

    const doctorId = await this.getFacilityDoctorId(user, clinicId);
    if (action === 'sign') return !!doctorId;
    // A linked doctor reads and also performs (ultrasound in a radiology center,
    // a gynaecologist's own ultrasound in a clinic).
    if (doctorId && (action === 'report' || action === 'perform')) return true;

    const staffRows: Array<{ role: string; permissions: string | string[] | null; role_permissions: string | string[] | null }> =
      await this.dataSource.query(
        `SELECT cs.role, cs.permissions, cr.permissions AS role_permissions
         FROM clinic_staff cs
         LEFT JOIN clinic_role cr ON cr.id = cs.custom_role_id
         WHERE cs.user_id = $1 AND cs.clinic_id = $2 AND cs.status = 'ACTIVE'`,
        [user.sub, clinicId],
      );
    for (const row of staffRows ?? []) {
      if (row.role === 'CLINIC_ADMIN') return true;
      const perms = new Set<string>(
        getEffectiveStaffPermissions({
          role: row.role,
          permissions: this.parsePgArray(row.permissions) as staff_permission[] | null,
          customRole: { permissions: (this.parsePgArray(row.role_permissions) ?? []) as staff_permission[] },
        }),
      );
      if (
        action === 'perform' &&
        (perms.has('PERFORM_IMAGING') || perms.has('UPLOAD_IMAGING_RESULTS') || perms.has('MANAGE_IMAGING_ORDERS'))
      ) return true;
      if (action === 'report' && perms.has('REPORT_IMAGING')) return true;
    }

    return this.canManageClinic(user, clinicId);
  }

  /**
   * True if the user holds a granular staff permission at a facility
   * (owners/managers always do).
   */
  async hasFacilityPermission(
    user: UserAccessContext,
    facilityId: string,
    permission: string,
  ): Promise<boolean> {
    if (this.isPlatformAdmin(user)) return true;
    const clinicId = await this.resolveToClinicId(facilityId);
    if (await this.canManageClinic(user, clinicId)) return true;
    const rows: Array<{ role: string; permissions: any; role_permissions: any }> =
      await this.dataSource.query(
        `SELECT cs.role, cs.permissions, cr.permissions AS role_permissions
         FROM clinic_staff cs
         LEFT JOIN clinic_role cr ON cr.id = cs.custom_role_id
         WHERE cs.user_id = $1 AND cs.clinic_id = $2 AND cs.status = 'ACTIVE'`,
        [user.sub, clinicId],
      );
    return (rows ?? []).some((row) =>
      holdsPermission(
        getEffectiveStaffPermissions({
          role: row.role,
          permissions: this.parsePgArray(row.permissions) as staff_permission[] | null,
          customRole: { permissions: (this.parsePgArray(row.role_permissions) ?? []) as staff_permission[] },
        }),
        permission,
      ),
    );
  }

  /** node-postgres returns enum[] columns as '{A,B}' strings. */
  private parsePgArray(v: string | string[] | null | undefined): string[] | null {
    if (v === null || v === undefined) return null;
    if (Array.isArray(v)) return v;
    const inner = v.replace(/^\{|\}$/g, '').trim();
    return inner ? inner.split(',').map((x) => x.replace(/"/g, '').trim()) : [];
  }
}

