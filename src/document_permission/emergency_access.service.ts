import {
  Injectable,
  NotFoundException,
  ForbiddenException,
} from '@nestjs/common';
import { nanoid } from 'nanoid';
import { permission_type, uploader_type } from 'src/common/enum/all.enum';
import { EmergencyAccessDto } from './dto/emergency-access.dto';
import { DocumentPermissionRepository } from './document_permission.repository';
import { EmergencyAccessRepository } from './emergency_access.repository';
import { EmergencyAccessEntity } from './entity/emergency_access.entity';
import { DocumentPermissionEntity } from './entity/document_permission.entity';

const EMERGENCY_DURATION_MINUTES = 10;
const MAX_EMERGENCY_PER_DOCTOR_PER_DAY = 10;
const COOLDOWN_SAME_PATIENT_MINUTES = 30;

@Injectable()
export class EmergencyAccessService {
  constructor(
    private readonly emergencyAccessRepository: EmergencyAccessRepository,
    private readonly documentPermissionRepository: DocumentPermissionRepository,
  ) {}

  async initiateEmergencyAccess(params: EmergencyAccessDto): Promise<{
    access: EmergencyAccessEntity;
    accessToken: string;
    expiresAt: Date;
    permissions: DocumentPermissionEntity[];
  }> {
    // ── Rate limiting ──────────────────────────────────────────────────
    // 1. Daily cap per doctor
    const todayCount = await this.emergencyAccessRepository.countByDoctorToday(
      params.accessedBy,
    );
    if (todayCount >= MAX_EMERGENCY_PER_DOCTOR_PER_DAY) {
      throw new ForbiddenException(
        `Daily emergency access limit reached (${MAX_EMERGENCY_PER_DOCTOR_PER_DAY}). Contact compliance for assistance.`,
      );
    }

    // 2. Cooldown per doctor-patient pair
    const recent =
      await this.emergencyAccessRepository.findRecentByDoctorAndPatient(
        params.accessedBy,
        params.patientId,
        COOLDOWN_SAME_PATIENT_MINUTES,
      );
    if (recent) {
      const cooldownEnds = new Date(
        recent.accessedAt.getTime() + COOLDOWN_SAME_PATIENT_MINUTES * 60 * 1000,
      );
      throw new ForbiddenException(
        `Emergency access for this patient is on cooldown until ${cooldownEnds.toISOString()}. ` +
          `If the previous access is still active, use the existing permissions.`,
      );
    }
    // ── End rate limiting ──────────────────────────────────────────────

    const accessToken = nanoid(32);
    const expiresAt = new Date(
      Date.now() + EMERGENCY_DURATION_MINUTES * 60 * 1000,
    );

    const access = await this.emergencyAccessRepository.createAccess({
      documentId: params.documentIds[0],
      documentsAccessed: params.documentIds,
      patientId: params.patientId,
      accessedBy: params.accessedBy,
      justification: params.justification,
      emergencyType: params.emergencyType,
      ipAddress: params.ipAddress,
      location: params.location,
      witnessId: params.witnessId,
      durationMinutes: EMERGENCY_DURATION_MINUTES,
    });

    // Auto-grant temporary permission for each document (10 min, watermarked)
    const permissions: DocumentPermissionEntity[] = [];
    for (const docId of params.documentIds) {
      // Deactivate any existing revoked permission so the new one takes effect
      const existing =
        await this.documentPermissionRepository.findActivePermission(
          params.accessedBy,
          docId,
        );
      if (existing) {
        // Already has active permission, skip
        permissions.push(existing);
        continue;
      }

      const perm = await this.documentPermissionRepository.createPermission({
        documentId: docId,
        granteeId: params.accessedBy,
        granteeType: uploader_type.DOCTOR,
        permission: permission_type.VIEW,
        grantedAt: new Date(),
        expiresAt,
        grantedById: params.accessedBy,
        isActive: true,
        patientId: params.patientId,
        purpose: 'EMERGENCY_ACCESS',
        watermarkToken: accessToken,
        allowedActions: ['VIEW'],
        notifyOnAccess: true,
        notifyPatientOnGrant: true,
        patientConsentObtained: false,
        legalBasis: `Emergency access: ${params.emergencyType} — ${params.justification}`,
        metadata: {
          emergencyAccessId: access.id,
          complianceFlags: ['EMERGENCY_ACCESS', 'REQUIRES_REVIEW'],
        },
      });
      permissions.push(perm);
    }

    return {
      access,
      accessToken,
      expiresAt,
      permissions,
    };
  }

  async reviewEmergencyAccess(
    accessId: string,
    reviewData: {
      reviewedBy: string;
      reviewStatus: EmergencyAccessEntity['reviewStatus'];
      reviewNotes?: string;
    },
  ): Promise<void> {
    const access = await this.emergencyAccessRepository.findById(accessId);
    if (!access) {
      throw new NotFoundException(`Emergency access ${accessId} not found`);
    }

    await this.emergencyAccessRepository.updateReview(accessId, {
      reviewedByCompliance: true,
      reviewedBy: reviewData.reviewedBy,
      reviewStatus: reviewData.reviewStatus,
      reviewNotes: reviewData.reviewNotes,
      reviewedAt: new Date(),
    });
  }

  async getByUser(userId: string): Promise<EmergencyAccessEntity[]> {
    return this.emergencyAccessRepository.findByUser(userId);
  }

  async getPendingReviews(): Promise<EmergencyAccessEntity[]> {
    return this.emergencyAccessRepository.findPendingReviews();
  }
}
