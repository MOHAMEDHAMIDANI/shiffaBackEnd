import { Injectable, Logger } from '@nestjs/common';
import { DataSource } from 'typeorm';
import { role_type } from 'src/common/enum/all.enum';

/**
 * Centralized clinic identity resolution.
 * Answers "what clinic does this entity belong to?" using QueryBuilder
 * via DataSource.getRepository() to avoid cross-module entity injection.
 */
const OWNER_ROLES = new Set<string>([
  role_type.CLINIC_OWNER,
  role_type.PHARMACY_OWNER,
  role_type.LAB_OWNER,
  role_type.RADIOLOGY_OWNER,
  role_type.HOSPITAL_OWNER,
]);

@Injectable()
export class ClinicContextService {
  private readonly logger = new Logger(ClinicContextService.name);

  constructor(private readonly dataSource: DataSource) {}

  /**
   * Resolve clinicId from a branchId.
   */
  async resolveFromBranch(branchId: string): Promise<string | null> {
    try {
      const result = await this.dataSource
        .createQueryBuilder()
        .select('cb.clinic_id', 'clinic_id')
        .from('clinic_branch', 'cb')
        .where('cb.id = :branchId', { branchId })
        .limit(1)
        .getRawOne();
      return result?.clinic_id ?? null;
    } catch (error) {
      this.logger.warn(
        `Could not resolve branchId ${branchId} to a clinic: ${error.message}`,
      );
      return null;
    }
  }

  /**
   * Resolve clinicId from a clinic owner's userId.
   */
  async resolveFromOwner(userId: string): Promise<string | null> {
    try {
      const result = await this.dataSource
        .createQueryBuilder()
        .select('c.id', 'id')
        .from('clinic', 'c')
        .innerJoin('clinic_owner', 'co', 'c.owner_id = co.id')
        .where('co.user_id = :userId', { userId })
        .andWhere('c.deleted_at IS NULL')
        .orderBy('c.parent_clinic_id IS NULL', 'DESC')
        .addOrderBy('c."createdAt"', 'ASC')
        .limit(1)
        .getRawOne();
      return result?.id ?? null;
    } catch (error) {
      this.logger.warn(
        `Could not resolve owner clinic for user ${userId}: ${error.message}`,
      );
      return null;
    }
  }

  /** The facility id if this user owns it (directly or via facility_ownership). */
  async ownsFacility(userId: string, clinicId: string): Promise<string | null> {
    try {
      const [row] = await this.dataSource.query(
        `SELECT c.id FROM clinic c
           LEFT JOIN clinic_owner co ON co.id = c.owner_id
          WHERE c.id = $2 AND c.deleted_at IS NULL
            AND (co.user_id = $1 OR EXISTS (
                 SELECT 1 FROM facility_ownership fo
                  WHERE fo.clinic_id = c.id AND fo.user_id = $1 AND fo.is_active))
          LIMIT 1`,
        [userId, clinicId],
      );
      return row?.id ?? null;
    } catch {
      return null;
    }
  }

  /**
   * Resolve clinicId from a doctorId (entity ID, not userId).
   * Tries primary branch first, then any active association.
   */
  async resolveFromDoctor(doctorId: string): Promise<string | null> {
    try {
      // Try primary branch first
      let result = await this.dataSource
        .createQueryBuilder()
        .select('cb.clinic_id', 'clinic_id')
        .from('doctor', 'd')
        .innerJoin('clinic_branch', 'cb', 'cb.id = d.primary_branch_id')
        .where('d.id = :doctorId', { doctorId })
        .limit(1)
        .getRawOne();

      if (result?.clinic_id) return result.clinic_id;

      // Fallback: any associated branch
      result = await this.dataSource
        .createQueryBuilder()
        .select('cb.clinic_id', 'clinic_id')
        .from('doctor_branch_associations', 'dba')
        .innerJoin('clinic_branch', 'cb', 'cb.id = dba.branch_id')
        .where('dba.doctor_id = :doctorId', { doctorId })
        .limit(1)
        .getRawOne();

      return result?.clinic_id ?? null;
    } catch (error) {
      this.logger.warn(
        `Could not resolve doctorId ${doctorId} to a clinic: ${error.message}`,
      );
      return null;
    }
  }

  /**
   * Resolve clinicId from a staff user's userId and role.
   * Checks clinic_staff, clinic_member (legacy), and doctor branch mappings.
   */
  async resolveFromStaffUser(
    userId: string,
    role: role_type,
  ): Promise<string | null> {
    try {
      // 1. Check clinic_staff
      let result = await this.dataSource
        .createQueryBuilder()
        .select('cs.clinic_id', 'clinic_id')
        .from('clinic_staff', 'cs')
        .where('cs.user_id = :userId', { userId })
        .limit(1)
        .getRawOne();

      if (result?.clinic_id) return result.clinic_id;

      // 2. Check clinic_member (legacy/fallback)
      result = await this.dataSource
        .createQueryBuilder()
        .select('cm.clinic_id', 'clinic_id')
        .from('clinic_member', 'cm')
        .where('cm.user_id = :userId', { userId })
        .limit(1)
        .getRawOne();

      if (result?.clinic_id) return result.clinic_id;

      // 3. DOCTOR-specific alternative mappings
      if (role === role_type.DOCTOR) {
        this.logger.debug(
          `[clinic-context] User ${userId} is DOCTOR, trying branch mappings...`,
        );

        // Try primary branch
        result = await this.dataSource
          .createQueryBuilder()
          .select('cb.clinic_id', 'clinic_id')
          .from('doctor', 'd')
          .innerJoin('clinic_branch', 'cb', 'cb.id = d.primary_branch_id')
          .where('d.user_id = :userId', { userId })
          .limit(1)
          .getRawOne();

        if (result?.clinic_id) return result.clinic_id;

        // Try associations
        result = await this.dataSource
          .createQueryBuilder()
          .select('cb.clinic_id', 'clinic_id')
          .from('doctor_branch_associations', 'dba')
          .innerJoin('clinic_branch', 'cb', 'cb.id = dba.branch_id')
          .innerJoin('doctor', 'd', 'd.id = dba.doctor_id')
          .where('d.user_id = :userId', { userId })
          .limit(1)
          .getRawOne();

        if (result?.clinic_id) return result.clinic_id;
      }

      return null;
    } catch (error) {
      this.logger.warn(
        `Could not resolve user ${userId} to a clinic: ${error.message}`,
      );
      return null;
    }
  }

  /**
   * Orchestrator: resolve clinicId from whatever identifiers are available.
   * Follows the same priority order as the original resolveClinicIdAndSubscription:
   *   1. Explicit clinicId passthrough
   *   2. branchId -> clinicId
   *   3. CLINIC_OWNER user -> clinicId
   *   4. doctorId -> clinicId
   *   5. Staff user (by role) -> clinicId
   */
  async resolve(params: {
    clinicId?: string | null;
    branchId?: string | null;
    doctorId?: string | null;
    user?: any | null;
  }): Promise<string | null> {
    const { clinicId: providedClinicId, branchId, doctorId, user } = params;

    this.logger.debug(
      `[clinic-context] Resolving clinic for clinicId=${providedClinicId}, branchId=${branchId}, doctorId=${doctorId}`,
    );

    let clinicId = providedClinicId ?? null;

    // 1. From branchId
    if (!clinicId && branchId) {
      clinicId = await this.resolveFromBranch(branchId);
    }

    // 2. From an owner (any facility type): the facility the session works
    //    in when the token carries it, else the owner's first facility.
    if (!clinicId && user && OWNER_ROLES.has(user.role)) {
      const userId = user.sub || user.id;
      clinicId =
        (user.activeFacilityId &&
          (await this.ownsFacility(userId, user.activeFacilityId))) ||
        (await this.resolveFromOwner(userId));
    }

    // 3. From doctorId (entity ID)
    if (!clinicId && doctorId) {
      clinicId = await this.resolveFromDoctor(doctorId);
    }

    // 4. From staff/user context (non-owner roles)
    if (
      !clinicId &&
      user &&
      (user.sub || user.id) &&
      user.role &&
      ![
        'CLINIC_OWNER',
        'PHARMACY_OWNER',
        'LAB_OWNER',
        'RADIOLOGY_OWNER',
      ].includes(user.role)
    ) {
      const userId = user.sub || user.id;
      clinicId = await this.resolveFromStaffUser(userId, user.role);
      if (clinicId) {
        this.logger.debug(
          `[clinic-context] Resolved clinicId ${clinicId} for user ${userId}`,
        );
      } else {
        this.logger.warn(
          `[clinic-context] Failed to resolve clinicId for user ${userId} (Role: ${user.role})`,
        );
      }
    }

    return clinicId;
  }
}
