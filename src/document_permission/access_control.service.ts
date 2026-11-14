import { Injectable, Logger } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { AccessPolicyRepository } from './access_policy.repository';
import { DocumentAccessLogRepository } from './document_access_log.repository';
import {
  DocumentPermissionService,
  AccessDecision,
} from './document_permission.service';
import { AccessPolicyEntity } from './entity/access_policy.entity';
import { AccessVerificationDto } from './dto/access-verification.dto';
import { MedicalDocumentEntity } from 'src/medical_document/entity/medical_document.entity';
import { security_level } from 'src/common/enum/all.enum';

interface PolicyCheckResult {
  passed: boolean;
  violations: string[];
  riskScore: number;
}

@Injectable()
export class AccessControlService {
  private readonly logger = new Logger(AccessControlService.name);

  constructor(
    private readonly documentPermissionService: DocumentPermissionService,
    private readonly accessPolicyRepository: AccessPolicyRepository,
    private readonly accessLogRepository: DocumentAccessLogRepository,
    @InjectRepository(MedicalDocumentEntity)
    private readonly medicalDocumentRepository: Repository<MedicalDocumentEntity>,
  ) {}

  async verifyAccess(params: AccessVerificationDto): Promise<AccessDecision> {
    if (!params.userId || !params.documentId) {
      return { allowed: false, reason: 'Missing user or document identifier' };
    }

    const decision = await this.documentPermissionService.checkPermission(
      params.userId,
      params.documentId,
      params.action,
    );

    if (!decision.allowed || !decision.permission) {
      // If permission was explicitly revoked, do NOT fall back to owner/uploader
      if (decision.reason === 'Permission was revoked') {
        return decision;
      }

      // Fallback: allow access if the user is the document owner, uploader, or belongs to the document's branch
      // This covers documents uploaded before auto-grant was implemented and enables branch-wide sharing
      try {
        const doc = await this.medicalDocumentRepository.findOne({
          where: { id: params.documentId },
          select: ['id', 'userId', 'uploaderId', 'branchId', 'securityLevel'],
        });

        if (doc) {
          let hasFallbackAccess = false;

          this.logger.debug(
            `[fallback] doc=${params.documentId} userId=${params.userId} branchId=${doc.branchId} secLevel=${doc.securityLevel} docOwner=${doc.userId} uploader=${doc.uploaderId}`,
          );

          if (doc.securityLevel === security_level.PUBLIC) {
            hasFallbackAccess = true;
            this.logger.debug(`[fallback] GRANTED via PUBLIC security level`);
          } else if (
            doc.userId === params.userId ||
            doc.uploaderId === params.userId
          ) {
            hasFallbackAccess = true;
            this.logger.debug(`[fallback] GRANTED via owner/uploader match`);
          } else if (doc.branchId) {
            // Check if user is active staff or doctor in the document's branch.
            // Three cases are handled:
            //   1. Staff directly assigned to this branch (s.branch_id = doc.branchId)
            //   2. Staff with a branch-association record for this branch
            //   3. Clinic-wide staff (branch_id IS NULL) whose clinic owns this branch
            const isStaff = await this.medicalDocumentRepository.manager.query(
              `SELECT s.id, s.status, s.branch_id FROM clinic_staff s
               LEFT JOIN staff_branch_associations sba ON s.id = sba.staff_id
               LEFT JOIN clinic_branch cb ON cb.clinic_id = s.clinic_id
               WHERE s.user_id = $1 AND s.status = 'ACTIVE'
               AND (s.branch_id = $2 OR sba.branch_id = $2 OR (s.branch_id IS NULL AND cb.id = $2)) LIMIT 1`,
              [params.userId, doc.branchId],
            );
            this.logger.debug(
              `[fallback] isStaff rows=${isStaff.length} for user=${params.userId} branch=${doc.branchId}`,
            );

            if (isStaff.length > 0) {
              hasFallbackAccess = true;
              this.logger.debug(
                `[fallback] GRANTED via staff branch membership`,
              );
            } else {
              const isDoctor =
                await this.medicalDocumentRepository.manager.query(
                  `SELECT 1 FROM doctor d 
                 JOIN doctor_branch_associations dba ON d.id = dba.doctor_id
                 WHERE d.user_id = $1 
                 AND dba.branch_id = $2 LIMIT 1`,
                  [params.userId, doc.branchId],
                );
              this.logger.debug(
                `[fallback] isDoctor rows=${isDoctor.length} for user=${params.userId} branch=${doc.branchId}`,
              );
              if (isDoctor.length > 0) {
                hasFallbackAccess = true;
                this.logger.debug(
                  `[fallback] GRANTED via doctor branch membership`,
                );
              } else {
                // Check if user is the clinic owner of the branch's clinic
                const isOwner =
                  await this.medicalDocumentRepository.manager.query(
                    `SELECT 1 FROM clinic_owner co
                     JOIN clinic c ON c.owner_id = co.id
                     JOIN clinic_branch cb ON cb.clinic_id = c.id
                     WHERE co.user_id = $1 AND cb.id = $2 LIMIT 1`,
                    [params.userId, doc.branchId],
                  );
                this.logger.debug(
                  `[fallback] isOwner rows=${isOwner.length} for user=${params.userId} branch=${doc.branchId}`,
                );
                if (isOwner.length > 0) {
                  hasFallbackAccess = true;
                  this.logger.debug(`[fallback] GRANTED via clinic owner`);
                } else {
                  this.logger.warn(
                    `[fallback] DENIED - user ${params.userId} is not staff/doctor/owner of branch ${doc.branchId}`,
                  );
                }
              }
            }
          } else {
            // No branchId: check if the user (doctor) has an active patient relationship
            // with the document's owner patient — valid for EHR external history access
            try {
              const hasPatientRelation = await this.medicalDocumentRepository.manager.query(
                `SELECT 1 FROM patient_doctor pd
                 JOIN patient p ON p.id = pd.patient_id
                 WHERE p.user_id = $1 AND pd.doctor_id IN (
                   SELECT id FROM doctor WHERE user_id = $2
                 )
                 AND pd.status = 'ACTIVE'
                 LIMIT 1`,
                [doc.userId, params.userId],
              );
              if (hasPatientRelation.length > 0) {
                hasFallbackAccess = true;
                this.logger.debug(`[fallback] GRANTED via active patient-doctor relationship (no branchId)`);
              } else {
                // Also check via visit: doctor requested EHR for this patient
                const hasVisitRelation = await this.medicalDocumentRepository.manager.query(
                  `SELECT 1 FROM visit v
                   JOIN doctor d ON d.id = v.doctor_id
                   WHERE d.user_id = $1 AND v.patient_id IN (
                     SELECT id FROM patient WHERE user_id = $2
                   )
                   LIMIT 1`,
                  [params.userId, doc.userId],
                );
                if (hasVisitRelation.length > 0) {
                  hasFallbackAccess = true;
                  this.logger.debug(`[fallback] GRANTED via visit relationship (no branchId)`);
                } else {
                  this.logger.warn(
                    `[fallback] DENIED - doc ${params.documentId} has no branchId and user ${params.userId} is not owner/uploader or patient-related`,
                  );
                }
              }
            } catch (relErr) {
              this.logger.warn(`[fallback] patient-relation check error: ${relErr.message}`);
              this.logger.warn(
                `[fallback] DENIED - doc ${params.documentId} has no branchId and user ${params.userId} is not owner/uploader`,
              );
            }
          }

          if (hasFallbackAccess) {
            this.logger.log(
              `Allowing fallback/branch access for user ${params.userId} on document ${params.documentId}`,
            );
            return {
              allowed: true,
              restrictions: {
                actionsAllowed: ['VIEW', 'DOWNLOAD', 'EDIT'],
                watermarkRequired: false,
                auditLevel: 'STANDARD' as const,
              },
            };
          }
        }
      } catch (err) {
        // If lookup fails, fall through to original denial
        this.logger.error(
          `Error during fallback access check: ${err.message}`,
          err.stack,
        );
      }
      return decision;
    }

    const policy = await this.accessPolicyRepository.findByPermissionId(
      decision.permission.id,
    );
    if (policy && policy.isActive) {
      const policyResult = await this.checkAccessPolicy(policy, {
        ipAddress: params.context.ipAddress,
        location: params.context.location,
        timestamp: new Date(),
        deviceId: params.context.deviceId,
        mfaVerified: params.context.mfaVerified ?? false,
      });

      if (!policyResult.passed) {
        return {
          allowed: false,
          reason: `Access policy violations: ${policyResult.violations.join(', ')}`,
          permission: decision.permission,
        };
      }

      const rateAllowed = await this.checkRateLimit(
        params.userId,
        params.documentId,
        policy,
        params.action,
      );
      if (!rateAllowed) {
        return {
          allowed: false,
          reason: 'Rate limit exceeded',
          permission: decision.permission,
        };
      }
    }

    return decision;
  }

  async logAccess(params: {
    documentId: string;
    accessedBy: string;
    permissionId?: string;
    accessType: string;
    wasAuthorized: boolean;
    denialReason?: string;
    durationSeconds?: number;
    context: {
      ipAddress: string;
      userAgent?: string;
      deviceId?: string;
      location?: string;
      sessionId?: string;
      mfaVerified?: boolean;
    };
  }): Promise<void> {
    await this.accessLogRepository.logAccess({
      documentId: params.documentId,
      accessedBy: params.accessedBy,
      permissionId: params.permissionId,
      accessType: params.accessType as any,
      wasAuthorized: params.wasAuthorized,
      denialReason: params.denialReason,
      durationSeconds: params.durationSeconds,
      ipAddress: params.context.ipAddress,
      userAgent: params.context.userAgent,
      deviceId: params.context.deviceId,
      location: params.context.location,
      additionalContext: {
        sessionId: params.context.sessionId,
        mfaVerified: params.context.mfaVerified,
      },
    });
  }

  async checkAccessPolicy(
    policy: AccessPolicyEntity,
    context: {
      ipAddress: string;
      location?: string;
      timestamp: Date;
      deviceId?: string;
      mfaVerified: boolean;
    },
  ): Promise<PolicyCheckResult> {
    const violations: string[] = [];

    if (policy.allowedIpRanges?.length) {
      const allowed = policy.allowedIpRanges.some((range) =>
        this.isIpInRange(context.ipAddress, range),
      );
      if (!allowed) {
        violations.push('IP_NOT_ALLOWED');
      }
    }

    if (policy.deniedIpRanges?.length) {
      const denied = policy.deniedIpRanges.some((range) =>
        this.isIpInRange(context.ipAddress, range),
      );
      if (denied) {
        violations.push('IP_DENIED');
      }
    }

    if (policy.allowedCountries?.length && context.location) {
      const allowed = policy.allowedCountries.includes(context.location);
      if (!allowed) {
        violations.push('COUNTRY_NOT_ALLOWED');
      }
    }

    if (policy.deniedCountries?.length && context.location) {
      const denied = policy.deniedCountries.includes(context.location);
      if (denied) {
        violations.push('COUNTRY_DENIED');
      }
    }

    if (policy.allowedDeviceIds?.length && context.deviceId) {
      if (!policy.allowedDeviceIds.includes(context.deviceId)) {
        violations.push('DEVICE_NOT_ALLOWED');
      }
    }

    if (policy.requireMfa && !context.mfaVerified) {
      violations.push('MFA_REQUIRED');
    }

    if (policy.timeRestrictions) {
      const timeAllowed = this.checkTimeRestrictions(
        policy.timeRestrictions,
        context.timestamp,
      );
      if (!timeAllowed) {
        violations.push('TIME_RESTRICTED');
      }
    }

    return {
      passed: violations.length === 0,
      violations,
      riskScore: violations.length * 10,
    };
  }

  async checkRateLimit(
    userId: string,
    documentId: string,
    policy: AccessPolicyEntity,
    action: string,
  ): Promise<boolean> {
    const now = new Date();
    const hourAgo = new Date(now.getTime() - 60 * 60 * 1000);
    const dayAgo = new Date(now.getTime() - 24 * 60 * 60 * 1000);

    if (policy.maxAccessesPerHour) {
      const count = await this.accessLogRepository.countAccessesSince(
        userId,
        documentId,
        hourAgo,
      );
      if (count >= policy.maxAccessesPerHour) {
        return false;
      }
    }

    if (policy.maxAccessesPerDay) {
      const count = await this.accessLogRepository.countAccessesSince(
        userId,
        documentId,
        dayAgo,
      );
      if (count >= policy.maxAccessesPerDay) {
        return false;
      }
    }

    if (action === 'DOWNLOAD' && policy.maxDownloadsPerDay) {
      const count = await this.accessLogRepository.countAccessesSince(
        userId,
        documentId,
        dayAgo,
        'DOWNLOAD',
      );
      if (count >= policy.maxDownloadsPerDay) {
        return false;
      }
    }

    return true;
  }

  private checkTimeRestrictions(
    restrictions: {
      daysOfWeek?: number[];
      startTime?: string;
      endTime?: string;
      blackoutDates?: string[];
    },
    timestamp: Date,
  ): boolean {
    if (restrictions.blackoutDates?.length) {
      const today = timestamp.toISOString().slice(0, 10);
      if (restrictions.blackoutDates.includes(today)) {
        return false;
      }
    }

    if (restrictions.daysOfWeek?.length) {
      const day = timestamp.getDay();
      if (!restrictions.daysOfWeek.includes(day)) {
        return false;
      }
    }

    if (restrictions.startTime && restrictions.endTime) {
      const [startH, startM] = restrictions.startTime.split(':').map(Number);
      const [endH, endM] = restrictions.endTime.split(':').map(Number);
      const minutes = timestamp.getHours() * 60 + timestamp.getMinutes();
      const start = startH * 60 + startM;
      const end = endH * 60 + endM;
      if (minutes < start || minutes > end) {
        return false;
      }
    }

    return true;
  }

  private isIpInRange(ip: string, range: string): boolean {
    if (!range.includes('/')) {
      return ip === range;
    }

    const [rangeIp, bits] = range.split('/');
    const maskBits = parseInt(bits, 10);
    if (Number.isNaN(maskBits)) {
      return false;
    }

    const ipLong = this.ipToLong(ip);
    const rangeLong = this.ipToLong(rangeIp);
    if (ipLong === null || rangeLong === null) {
      return false;
    }

    const mask = maskBits === 0 ? 0 : ~((1 << (32 - maskBits)) - 1);
    return (ipLong & mask) === (rangeLong & mask);
  }

  private ipToLong(ip: string): number | null {
    const parts = ip.split('.').map((part) => parseInt(part, 10));
    if (parts.length !== 4 || parts.some((part) => Number.isNaN(part))) {
      return null;
    }

    return (
      ((parts[0] << 24) >>> 0) + (parts[1] << 16) + (parts[2] << 8) + parts[3]
    );
  }
}
