import {
  BadRequestException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { EventEmitter2 } from '@nestjs/event-emitter';
import {
  NotificationChannel,
  permission_type,
  uploader_type,
} from 'src/common/enum/all.enum';
import { AccessPolicyRepository } from './access_policy.repository';
import { DocumentAccessLogRepository } from './document_access_log.repository';
import { DocumentPermissionRepository } from './document_permission.repository';
import { PermissionRequestRepository } from './permission_request.repository';
import { GrantPermissionDto } from './dto/grant-permission.dto';
import { BulkGrantPermissionDto } from './dto/bulk-grant-permission.dto';
import { DelegatePermissionDto } from './dto/delegate-permission.dto';
import { RequestPermissionDto } from './dto/request-permission.dto';
import { DocumentPermissionEntity } from './entity/document_permission.entity';
import { PermissionRequestEntity } from './entity/permission_request.entity';
import { defaultActions } from './permission-presenter.service';

export interface AccessDecision {
  allowed: boolean;
  reason?: string;
  permission?: DocumentPermissionEntity;
  requiresAdditionalVerification?: {
    mfa?: boolean;
    deviceVerification?: boolean;
  };
  restrictions?: {
    actionsAllowed: string[];
    watermarkRequired: boolean;
    auditLevel: 'STANDARD' | 'ENHANCED';
  };
}

@Injectable()
export class DocumentPermissionService {
  constructor(
    private readonly documentPermissionRepository: DocumentPermissionRepository,
    private readonly permissionRequestRepository: PermissionRequestRepository,
    private readonly accessPolicyRepository: AccessPolicyRepository,
    private readonly accessLogRepository: DocumentAccessLogRepository,
    private readonly eventEmitter: EventEmitter2,
  ) {}

  async requestPermission(
    params: RequestPermissionDto,
  ): Promise<PermissionRequestEntity> {
    // --- Guard: block duplicate PENDING requests for any overlapping documents ---
    const pendingDuplicates =
      await this.permissionRequestRepository.findPendingByRequesterAndDocuments(
        params.requestedBy,
        params.documentIds,
      );
    if (pendingDuplicates.length > 0) {
      const overlapping = pendingDuplicates
        .flatMap((r) => r.documentIds)
        .filter((id) => params.documentIds.includes(id));
      throw new BadRequestException(
        `You already have a pending request for ${overlapping.length} of these documents. Please wait for a response or cancel the existing request.`,
      );
    }

    // --- Guard: block requests when user already has active permission ---
    for (const docId of params.documentIds) {
      const existing =
        await this.documentPermissionRepository.findActivePermission(
          params.granteeId,
          docId,
        );
      if (existing) {
        throw new BadRequestException(
          `You already have active access to one or more of these documents. No new request needed.`,
        );
      }
    }

    return this.permissionRequestRepository.createRequest({
      documentIds: params.documentIds,
      requestedBy: params.requestedBy,
      granteeId: params.granteeId,
      granteeType: params.granteeType ?? uploader_type.USER,
      patientId: params.patientId,
      requestedPermission: params.requestedPermission,
      reason: params.reason,
      clinicalJustification: params.clinicalJustification,
      priority: params.priority ?? 'NORMAL',
      requestedExpiryDate: params.requestedExpiryDate
        ? new Date(params.requestedExpiryDate)
        : null,
      requiresPatientConsent: params.requiresPatientConsent ?? false,
    });
  }

  async approvePermissionRequest(
    requestId: string,
    approverId: string,
    responseNote?: string,
    options: { expiresAt?: Date | null } = {},
  ): Promise<DocumentPermissionEntity[]> {
    const request = await this.permissionRequestRepository.findById(requestId);
    if (!request) {
      throw new NotFoundException(`Permission request ${requestId} not found`);
    }

    if (request.status !== 'PENDING') {
      throw new BadRequestException('Permission request is not pending');
    }

    request.status = 'APPROVED';
    request.respondedBy = approverId;
    request.respondedAt = new Date();
    request.responseNote = responseNote;
    request.patientConsentObtained = true;
    request.patientConsentDate = new Date();

    const permissions: DocumentPermissionEntity[] = [];
    const expiry = options.expiresAt
      ? new Date(options.expiresAt)
      : request.requestedExpiryDate
        ? new Date(request.requestedExpiryDate)
        : new Date(Date.now() + 30 * 24 * 60 * 60 * 1000);

    for (const documentId of request.documentIds) {
      // Already granted (e.g. approved twice from two tabs) → reuse.
      const existing = await this.documentPermissionRepository.findActivePermission(request.granteeId, documentId);
      if (existing) {
        permissions.push(existing);
        continue;
      }
      const permission =
        await this.documentPermissionRepository.createPermission({
          documentId,
          granteeId: request.granteeId,
          granteeType: request.granteeType,
          permission: request.requestedPermission,
          // VIEW means view-only; DOWNLOAD adds download; etc.
          allowedActions: defaultActions(request.requestedPermission),
          purpose: request.reason ? `Approved request: ${request.reason}`.slice(0, 500) : 'Approved access request',
          grantedAt: new Date(),
          expiresAt: expiry,
          grantedById: approverId,
          isActive: true,
          patientId: request.patientId,
          patientConsentObtained: true,
          patientConsentDate: new Date(),
        });

      permissions.push(permission);

      // Notify the grantee (doctor, clinic or user) that access was granted.
      if (permission.granteeId && permission.granteeId !== approverId) {
        const fullPermission = await this.documentPermissionRepository.findById(
          permission.id,
        );
        if (fullPermission) {
          this.eventEmitter.emit('document.shared', {
            eventName: 'document.shared',
            documentId: fullPermission.documentId,
            recipientIds: [fullPermission.granteeId],
            channels: [NotificationChannel.IN_APP],
            context: {
              documentTitle: fullPermission.document?.title || 'Document',
              sharedBy: fullPermission.grantedBy?.firstName || 'Staff',
              permissionType: fullPermission.permission,
            },
            data: {
              documentId: fullPermission.documentId,
              permissionId: fullPermission.id,
            },
          });
        }
      }
    }

    request.resultingPermissionId = permissions[0]?.id ?? null as any;
    await this.permissionRequestRepository.createRequest(request);

    return permissions;
  }

  /** Requester withdraws a pending request. */
  async cancelPermissionRequest(requestId: string, callerId: string): Promise<PermissionRequestEntity> {
    const request = await this.permissionRequestRepository.findById(requestId);
    if (!request) throw new NotFoundException(`Permission request ${requestId} not found`);
    if (request.requestedBy !== callerId) throw new BadRequestException('Only the requester can cancel this request');
    if (request.status !== 'PENDING') throw new BadRequestException('Permission request is not pending');
    request.status = 'CANCELLED';
    request.respondedBy = callerId;
    request.respondedAt = new Date();
    return this.permissionRequestRepository.createRequest(request);
  }

  /**
   * Patient (or record custodian) shares documents directly with someone —
   * no request round-trip. One permission row per document.
   */
  async shareDocuments(params: {
    documentIds: string[];
    granteeId: string;
    granteeType: uploader_type;
    permission: permission_type;
    expiresAt: Date;
    purpose?: string;
    patientId?: string | null;
  }, grantedById: string): Promise<DocumentPermissionEntity[]> {
    const out: DocumentPermissionEntity[] = [];
    for (const documentId of [...new Set(params.documentIds)]) {
      const existing = await this.documentPermissionRepository.findActivePermission(params.granteeId, documentId);
      if (existing) {
        // Upgrade / extend the existing grant instead of stacking duplicates.
        existing.permission = params.permission;
        existing.allowedActions = defaultActions(params.permission);
        if (!existing.expiresAt || existing.expiresAt < params.expiresAt) existing.expiresAt = params.expiresAt;
        out.push(await this.documentPermissionRepository.savePermission(existing));
        continue;
      }
      out.push(await this.grantPermission({
        documentId,
        granteeId: params.granteeId,
        granteeType: params.granteeType,
        permission: params.permission,
        allowedActions: defaultActions(params.permission) as any,
        expiresAt: params.expiresAt.toISOString(),
        grantedById,
        patientId: params.patientId ?? undefined,
        purpose: params.purpose || 'Shared by patient',
      } as any));
    }
    return out;
  }

  async denyPermissionRequest(
    requestId: string,
    responderId: string,
    responseNote?: string,
  ): Promise<PermissionRequestEntity> {
    const request = await this.permissionRequestRepository.findById(requestId);
    if (!request) {
      throw new NotFoundException(`Permission request ${requestId} not found`);
    }

    if (request.status !== 'PENDING') {
      throw new BadRequestException('Permission request is not pending');
    }

    request.status = 'DENIED';
    request.respondedBy = responderId;
    request.respondedAt = new Date();
    request.responseNote = responseNote;
    return this.permissionRequestRepository.createRequest(request);
  }

  async grantPermission(
    params: GrantPermissionDto,
  ): Promise<DocumentPermissionEntity> {
    const allowedActions = (params.allowedActions ?? [params.permission]).map(
      (action) => String(action),
    );
    const result = await this.documentPermissionRepository.createPermission({
      documentId: params.documentId,
      granteeId: params.granteeId,
      granteeType: params.granteeType,
      permission: params.permission,
      grantedAt: new Date(),
      expiresAt: new Date(params.expiresAt),
      grantedById: params.grantedById,
      isActive: true,
      patientId: params.patientId,
      purpose: params.purpose,
      canDelegate: params.canDelegate ?? false,
      maxDelegationDepth: params.maxDelegationDepth,
      allowedActions,
      requireMfa: params.requireMfa ?? false,
      requireDeviceVerification: params.requireDeviceVerification ?? false,
      notifyOnAccess: params.notifyOnAccess ?? true,
      notifyPatientOnGrant: params.notifyPatientOnGrant ?? true,
      legalBasis: params.legalBasis,
    });

    // Notify the grantee about the shared document (skip self-grants on upload)
    if (result.granteeId && result.granteeId !== result.grantedById) {
      const fullPermission = await this.documentPermissionRepository.findById(
        result.id,
      );
      if (fullPermission) {
        this.eventEmitter.emit('document.shared', {
          eventName: 'document.shared',
          documentId: fullPermission.documentId,
          recipientIds: [fullPermission.granteeId],
          channels: [NotificationChannel.IN_APP],
          context: {
            documentTitle: fullPermission.document?.title || 'Document',
            sharedBy: fullPermission.grantedBy?.firstName || 'Staff',
            permissionType: fullPermission.permission,
          },
          data: {
            documentId: fullPermission.documentId,
            permissionId: fullPermission.id,
          },
        });
      }
    }

    return result;
  }

  async bulkGrantPermission(
    params: BulkGrantPermissionDto,
  ): Promise<DocumentPermissionEntity[]> {
    const results: DocumentPermissionEntity[] = [];
    for (const grant of params.grants) {
      results.push(await this.grantPermission(grant));
    }
    return results;
  }

  async revokePermission(
    permissionId: string,
    revokedBy: string,
    reason: string,
  ): Promise<void> {
    const permission =
      await this.documentPermissionRepository.findById(permissionId);
    if (!permission) {
      throw new NotFoundException(`Permission ${permissionId} not found`);
    }

    permission.revokedAt = new Date();
    permission.revokeReason = reason || 'Revoked';
    permission.isActive = false;
    permission.revokedById = revokedBy; // keep grantedById intact for the audit trail
    await this.documentPermissionRepository.savePermission(permission);

    if (permission.granteeId && permission.granteeId !== revokedBy) {
      this.eventEmitter.emit('document.access_revoked', {
        eventName: 'document.access_revoked',
        documentId: permission.documentId,
        recipientIds: [permission.granteeId],
        channels: [NotificationChannel.IN_APP],
        context: { documentTitle: permission.document?.title || 'Document' },
        data: { documentId: permission.documentId, permissionId: permission.id },
      });
    }
  }

  async extendPermission(
    permissionId: string,
    newExpiryDate: Date,
  ): Promise<void> {
    const permission =
      await this.documentPermissionRepository.findById(permissionId);
    if (!permission) {
      throw new NotFoundException(`Permission ${permissionId} not found`);
    }

    permission.expiresAt = newExpiryDate;
    await this.documentPermissionRepository.savePermission(permission);
  }

  async modifyPermission(
    permissionId: string,
    updates: Partial<DocumentPermissionEntity>,
  ): Promise<void> {
    const permission =
      await this.documentPermissionRepository.findById(permissionId);
    if (!permission) {
      throw new NotFoundException(`Permission ${permissionId} not found`);
    }

    Object.assign(permission, updates);
    await this.documentPermissionRepository.savePermission(permission);
  }

  async delegatePermission(
    params: DelegatePermissionDto,
  ): Promise<DocumentPermissionEntity> {
    const source = await this.documentPermissionRepository.findById(
      params.permissionId,
    );
    if (!source) {
      throw new NotFoundException(
        `Permission ${params.permissionId} not found`,
      );
    }

    if (!source.canDelegate) {
      throw new BadRequestException(
        'Delegation is not allowed for this permission',
      );
    }

    const nextLevel = source.delegationLevel + 1;
    if (source.maxDelegationDepth && nextLevel > source.maxDelegationDepth) {
      throw new BadRequestException('Delegation depth exceeded');
    }

    return this.documentPermissionRepository.createPermission({
      documentId: source.documentId,
      granteeId: params.granteeId,
      granteeType: params.granteeType,
      permission: params.permission,
      grantedAt: new Date(),
      expiresAt: source.expiresAt,
      grantedById: params.delegatedById,
      isActive: true,
      patientId: source.patientId,
      purpose: params.purpose ?? source.purpose,
      canDelegate: source.canDelegate,
      delegatedFrom: source.id,
      delegationLevel: nextLevel,
      maxDelegationDepth:
        params.maxDelegationDepth ?? source.maxDelegationDepth,
      allowedActions: source.allowedActions,
      requireMfa: params.requireMfa ?? source.requireMfa,
      requireDeviceVerification:
        params.requireDeviceVerification ?? source.requireDeviceVerification,
      notifyOnAccess: source.notifyOnAccess,
      notifyPatientOnGrant: source.notifyPatientOnGrant,
      legalBasis: source.legalBasis,
    });
  }

  async checkPermission(
    userId: string,
    documentId: string,
    action: string,
  ): Promise<AccessDecision> {
    // Check for active permission first (including emergency access)
    const permission =
      await this.documentPermissionRepository.findActivePermission(
        userId,
        documentId,
      );

    if (!permission) {
      // No active permission — check if it was explicitly revoked
      const wasRevoked =
        await this.documentPermissionRepository.hasRevokedPermission(
          userId,
          documentId,
        );
      if (wasRevoked) {
        return { allowed: false, reason: 'Permission was revoked' };
      }
      return { allowed: false, reason: 'No active permission found' };
    }

    if (permission.expiresAt && permission.expiresAt < new Date()) {
      return { allowed: false, reason: 'Permission has expired' };
    }

    if (!this.isActionAllowed(permission, action)) {
      return { allowed: false, reason: 'Action not allowed' };
    }

    return {
      allowed: true,
      permission,
      requiresAdditionalVerification: {
        mfa: permission.requireMfa,
        deviceVerification: permission.requireDeviceVerification,
      },
      restrictions: {
        actionsAllowed: (
          permission.allowedActions ?? [permission.permission]
        ).map((action) => String(action)),
        watermarkRequired: Boolean(permission.watermarkToken),
        auditLevel: 'ENHANCED',
      },
    };
  }

  async getUserPermissions(
    userId: string,
  ): Promise<DocumentPermissionEntity[]> {
    return this.documentPermissionRepository.findByGrantee(userId);
  }

  async getPermissionById(
    permissionId: string,
  ): Promise<DocumentPermissionEntity> {
    const permission =
      await this.documentPermissionRepository.findById(permissionId);
    if (!permission) {
      throw new NotFoundException(`Permission ${permissionId} not found`);
    }
    return permission;
  }

  async getDocumentPermissions(
    documentId: string,
  ): Promise<DocumentPermissionEntity[]> {
    return this.documentPermissionRepository.findByDocument(documentId);
  }

  async getPendingRequests(): Promise<PermissionRequestEntity[]> {
    return this.permissionRequestRepository.findPending();
  }

  async getMyRequests(userId: string): Promise<PermissionRequestEntity[]> {
    return this.permissionRequestRepository.findByRequester(userId);
  }

  async getPatientPermissions(
    patientId: string,
  ): Promise<DocumentPermissionEntity[]> {
    return this.documentPermissionRepository.findByPatient(patientId);
  }

  async getPendingRequestsForPatient(
    patientId: string,
  ): Promise<PermissionRequestEntity[]> {
    return this.permissionRequestRepository.findPendingByPatient(patientId);
  }

  async getRequestsForPatient(
    patientId: string,
  ): Promise<PermissionRequestEntity[]> {
    return this.permissionRequestRepository.findByPatient(patientId);
  }

  async getPermissionChain(
    permissionId: string,
  ): Promise<DocumentPermissionEntity[]> {
    return this.documentPermissionRepository.findDelegationChain(permissionId);
  }

  async cleanupExpiredPermissions(): Promise<number> {
    const now = new Date();
    const expired =
      await this.documentPermissionRepository.findExpiredBefore(now);

    for (const permission of expired) {
      permission.isActive = false;
      permission.expiredAt = now; // NOT revokedAt: expiry must not look like a revocation
      permission.revokeReason = 'EXPIRED';
      await this.documentPermissionRepository.savePermission(permission);
    }

    // Requests nobody answered within 30 days, or whose requested end date passed.
    await this.permissionRequestRepository.expireStale(now);

    return expired.length;
  }

  async autoRevokeUnusedPermissions(inactiveDays: number): Promise<number> {
    const cutoff = new Date(Date.now() - inactiveDays * 24 * 60 * 60 * 1000);
    const permissions =
      await this.documentPermissionRepository.findActivePermissions();

    let revoked = 0;
    for (const permission of permissions) {
      const accessCount = await this.accessLogRepository.countAccessesSince(
        permission.granteeId,
        permission.documentId,
        cutoff,
      );
      if (accessCount === 0) {
        permission.isActive = false;
        permission.revokedAt = new Date();
        permission.revokeReason = `Inactive for ${inactiveDays} days`;
        await this.documentPermissionRepository.savePermission(permission);
        revoked += 1;
      }
    }

    return revoked;
  }

  private isActionAllowed(
    permission: DocumentPermissionEntity,
    action: string,
  ): boolean {
    const actions = permission.allowedActions?.length
      ? permission.allowedActions
      : defaultActions(permission.permission);
    if (actions.includes(action)) return true;
    // Printing a viewed document is a view (the viewer prints watermarked pages).
    return action === 'PRINT' && actions.includes('VIEW');
  }
}
