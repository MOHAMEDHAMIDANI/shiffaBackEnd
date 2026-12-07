import {
  BadRequestException,
  Body,
  Controller,
  Delete,
  ForbiddenException,
  Get,
  NotFoundException,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  Query,
  Req,
  UseGuards,
} from '@nestjs/common';
import { EventEmitter2 } from '@nestjs/event-emitter';
import { Request } from 'express';
import { DataSource } from 'typeorm';
import { AccessPolicyRepository } from './access_policy.repository';
import { ComplianceService } from './compliance.service';
import { ConsentManagementService } from './consent_management.service';
import { DocumentAccessLogRepository } from './document_access_log.repository';
import { DocumentPermissionService } from './document_permission.service';
import { DocumentPermissionRepository } from './document_permission.repository';
import { PermissionRequestRepository } from './permission_request.repository';
import { EmergencyAccessService } from './emergency_access.service';
import { EmergencyAccessRepository } from './emergency_access.repository';
import { SecurityMonitoringService } from './security_monitoring.service';
import { PermissionAuthzService, Caller } from './permission-authz.service';
import { DocumentPermissionEntity } from './entity/document_permission.entity';
import { PermissionPresenterService } from './permission-presenter.service';
import { AccessPolicyDto } from './dto/access-policy.dto';
import { BulkGrantPermissionDto } from './dto/bulk-grant-permission.dto';
import { ComplianceReportDto } from './dto/compliance-report.dto';
import { DelegatePermissionDto } from './dto/delegate-permission.dto';
import { EmergencyAccessDto } from './dto/emergency-access.dto';
import { GrantPermissionDto } from './dto/grant-permission.dto';
import { RecordConsentDto } from './dto/record-consent.dto';
import { RequestPermissionDto } from './dto/request-permission.dto';
import { ShareDocumentsDto, RespondRequestDto } from './dto/share-documents.dto';
import { AuthGuard } from 'src/auth/auth.guard';
import { RolesGuard } from 'src/common/guards/roles.guard';
import { Roles } from 'src/common/decorators/roles.decorator';
import { AuthorizedInHandler } from 'src/common/decorators/authorized-in-handler.decorator';
import { NotificationChannel, role_type, uploader_type } from 'src/common/enum/all.enum';

/**
 * Document permissions, access requests and emergency access.
 *
 * Identity always comes from the session (req.user.sub); body/query user ids
 * are ignored. Approving / denying / sharing requires controlling the
 * documents (the patient, or the clinic custodian for guest records).
 */
@Controller('permissions')
@UseGuards(AuthGuard, RolesGuard)
@AuthorizedInHandler('assertSelfOrAdmin, assertControlsDocuments, assertCanManagePermission (admin routes also @Roles)')
export class DocumentPermissionController {
  constructor(
    private readonly permissionService: DocumentPermissionService,
    private readonly permissionRepo: DocumentPermissionRepository,
    private readonly requestRepo: PermissionRequestRepository,
    private readonly accessPolicyRepository: AccessPolicyRepository,
    private readonly accessLogRepository: DocumentAccessLogRepository,
    private readonly emergencyAccessService: EmergencyAccessService,
    private readonly emergencyRepo: EmergencyAccessRepository,
    private readonly securityMonitoringService: SecurityMonitoringService,
    private readonly complianceService: ComplianceService,
    private readonly consentManagementService: ConsentManagementService,
    private readonly authz: PermissionAuthzService,
    private readonly presenter: PermissionPresenterService,
    private readonly eventEmitter: EventEmitter2,
    private readonly dataSource: DataSource,
  ) {}

  private caller(req: Request): Caller {
    const u: any = (req as any).user;
    if (!u?.sub) throw new ForbiddenException('Not authenticated');
    return u;
  }

  /** Self or platform admin only — no more "any doctor may read anyone's permissions". */
  private assertSelfOrAdmin(req: Request, targetUserId?: string): string {
    const c = this.caller(req);
    if (!targetUserId || targetUserId === c.sub || this.authz.isPlatformAdmin(c)) return targetUserId || c.sub;
    throw new ForbiddenException('You can only access your own data');
  }

  private assertAdmin(req: Request) {
    if (!this.authz.isPlatformAdmin(this.caller(req))) throw new ForbiddenException('Admins only');
  }

  private granteeTypeFor(c: Caller): uploader_type {
    const role = c.activeRole || c.role;
    if (role === 'DOCTOR') return uploader_type.DOCTOR;
    if (['CLINIC_OWNER', 'CLINIC_ADMIN', 'CLINIC'].includes(role as string)) return uploader_type.CLINIC;
    return uploader_type.USER;
  }

  private async notifyRecipients(eventName: string, recipientIds: (string | null | undefined)[], context: any, data: any) {
    const ids = [...new Set(recipientIds.filter(Boolean))] as string[];
    if (!ids.length) return;
    this.eventEmitter.emit(eventName, {
      eventName,
      documentId: data?.documentId || data?.requestId,
      recipientIds: ids,
      channels: [NotificationChannel.IN_APP],
      context,
      data,
    });
  }

  private async callerName(c: Caller): Promise<string> {
    const [p] = await this.presenter.presentRequests([{ requestedBy: c.sub, granteeId: c.sub, documentIds: [] } as any]);
    return p?.requesterName || '';
  }

  // ── Requests ─────────────────────────────────────────────────────

  @Post('request')
  async requestPermission(@Req() req: Request, @Body() body: RequestPermissionDto) {
    const c = this.caller(req);
    const docs = await this.authz.loadDocuments(body.documentIds);
    if (docs.length !== new Set(body.documentIds).size) throw new BadRequestException('Unknown document');
    if (await this.authz.controlsDocuments(c, body.documentIds)) {
      throw new BadRequestException('You already control these documents');
    }
    const patientUserId = await this.authz.patientUserIdFor(body.documentIds);
    const request = await this.permissionService.requestPermission({
      ...body,
      requestedBy: c.sub,
      granteeId: c.sub,
      granteeType: this.granteeTypeFor(c),
      patientId: patientUserId ?? undefined,
    });

    // Tell whoever can answer (patient, or the custodian clinic managers).
    const recipients = patientUserId ? [patientUserId] : await this.custodianManagers(docs);
    await this.notifyRecipients('document.access_requested', recipients,
      { requesterName: await this.callerName(c), count: body.documentIds.length },
      { requestId: request.id, url: `/User/accessRequests?request=${request.id}` });

    const [presented] = await this.presenter.presentRequests([request]);
    return presented;
  }

  private async custodianManagers(docs: any[]): Promise<string[]> {
    const clinicIds = [...new Set(docs.map((d) => d.branch?.clinicId).filter(Boolean))];
    if (!clinicIds.length) return [];
    const rows: { user_id: string }[] = await this.dataSource.query(
      `SELECT user_id FROM clinic_staff WHERE clinic_id = ANY($1) AND status = 'ACTIVE' AND role = 'CLINIC_ADMIN'
       UNION SELECT user_id FROM facility_ownership WHERE clinic_id = ANY($1)
       UNION SELECT co.user_id FROM clinic c JOIN clinic_owner co ON co.id = c.owner_id WHERE c.id = ANY($1)`,
      [clinicIds],
    );
    return rows.map((r) => r.user_id);
  }

  private async loadRequestForResponder(req: Request, requestId: string) {
    const c = this.caller(req);
    const request = await this.requestRepo.findById(requestId);
    if (!request) throw new NotFoundException('Request not found');
    const allowed =
      request.patientId === c.sub ||
      (await this.authz.controlsDocuments(c, request.documentIds));
    if (!allowed) throw new ForbiddenException('Only the patient (or record custodian) can answer this request');
    return { c, request };
  }

  @Post('request/:requestId/approve')
  async approveRequest(
    @Req() req: Request,
    @Param('requestId', ParseUUIDPipe) requestId: string,
    @Body() body: RespondRequestDto,
  ) {
    const { c, request } = await this.loadRequestForResponder(req, requestId);
    const permissions = await this.permissionService.approvePermissionRequest(
      requestId,
      c.sub,
      body?.responseNote,
      { expiresAt: body?.expiresAt ? new Date(body.expiresAt) : null },
    );
    await this.notifyRecipients('document.access_approved', [request.granteeId],
      { responderName: await this.callerName(c), count: permissions.length },
      { requestId, url: '/Doctor/MedicalRecords' });
    return this.presenter.presentPermissions(permissions);
  }

  @Post('request/:requestId/deny')
  async denyRequest(
    @Req() req: Request,
    @Param('requestId', ParseUUIDPipe) requestId: string,
    @Body() body: RespondRequestDto,
  ) {
    const { c, request } = await this.loadRequestForResponder(req, requestId);
    const result = await this.permissionService.denyPermissionRequest(requestId, c.sub, body?.responseNote);
    await this.notifyRecipients('document.access_denied', [request.granteeId],
      { responderName: await this.callerName(c) }, { requestId, url: '/Doctor/MedicalRecords' });
    const [presented] = await this.presenter.presentRequests([result]);
    return presented;
  }

  @Post('request/:requestId/cancel')
  async cancelRequest(@Req() req: Request, @Param('requestId', ParseUUIDPipe) requestId: string) {
    const c = this.caller(req);
    const result = await this.permissionService.cancelPermissionRequest(requestId, c.sub);
    const [presented] = await this.presenter.presentRequests([result]);
    return presented;
  }

  @Get('requests/pending')
  @Roles(role_type.ADMIN, role_type.SUPER_ADMIN)
  async getPendingRequests(@Req() req: Request) {
    this.assertAdmin(req);
    return this.presenter.presentRequests(await this.permissionService.getPendingRequests());
  }

  /** Requests I sent (doctor / clinic side). */
  @Get('requests/my-requests')
  async getMyRequests(@Req() req: Request, @Query('userId') userId?: string) {
    const id = this.assertSelfOrAdmin(req, userId);
    return this.presenter.presentRequests(await this.permissionService.getMyRequests(id));
  }

  /** Requests I can answer: as the patient, or as custodian of guest records. */
  @Get('requests/incoming')
  async getIncomingRequests(@Req() req: Request) {
    const c = this.caller(req);
    const ids = await this.authz.respondableRequestIds(c.sub);
    return this.presenter.presentRequests(await this.requestRepo.findByIds(ids));
  }

  @Get('requests/patient/:patientId')
  async getPatientRequests(@Req() req: Request, @Param('patientId') patientId: string) {
    const id = this.assertSelfOrAdmin(req, patientId);
    return this.presenter.presentRequests(await this.permissionService.getRequestsForPatient(id));
  }

  @Get('requests/patient/:patientId/pending')
  async getPendingPatientRequests(@Req() req: Request, @Param('patientId') patientId: string) {
    const id = this.assertSelfOrAdmin(req, patientId);
    return this.presenter.presentRequests(await this.permissionService.getPendingRequestsForPatient(id));
  }

  // ── Permissions ──────────────────────────────────────────────────

  /** Grants I hold (doctor side). */
  @Get('user/:userId')
  async getUserPermissions(@Req() req: Request, @Param('userId') userId: string) {
    const id = this.assertSelfOrAdmin(req, userId);
    return this.presenter.presentPermissions(await this.permissionService.getUserPermissions(id));
  }

  /** Grants on my documents (patient side). */
  @Get('patient/:patientId')
  async getPatientPermissions(@Req() req: Request, @Param('patientId') patientId: string) {
    const id = this.assertSelfOrAdmin(req, patientId);
    const rows = await this.dataSource
      .getRepository(DocumentPermissionEntity)
      .createQueryBuilder('p')
      .leftJoin('p.document', 'd')
      .where('(p.patientId = :id OR d.userId = :id)', { id })
      // Don't list the patient's own auto-grants or the uploader's self-grant.
      .andWhere('p.granteeId <> :id', { id })
      .andWhere("COALESCE(p.purpose, '') NOT LIKE 'Auto-granted%'")
      .orderBy('p.grantedAt', 'DESC')
      .getMany();
    return this.presenter.presentPermissions(rows);
  }

  @Get('document/:documentId')
  async getDocumentPermissions(@Req() req: Request, @Param('documentId', ParseUUIDPipe) documentId: string) {
    await this.authz.assertControlsDocuments(this.caller(req), [documentId]);
    return this.presenter.presentPermissions(await this.permissionService.getDocumentPermissions(documentId));
  }

  /** Patient (or custodian) shares documents directly with a doctor / user. */
  @Post('share')
  async share(@Req() req: Request, @Body() body: ShareDocumentsDto) {
    const c = this.caller(req);
    await this.authz.assertControlsDocuments(c, body.documentIds);
    if (body.granteeId === c.sub) throw new BadRequestException('You already own these documents');
    const grantee: any[] = await this.dataSource.query(`SELECT id, role FROM "user" WHERE id = $1`, [body.granteeId]);
    if (!grantee.length) throw new NotFoundException('Recipient not found');
    const granteeType = grantee[0].role === 'DOCTOR' ? uploader_type.DOCTOR
      : ['CLINIC_OWNER', 'CLINIC_ADMIN'].includes(grantee[0].role) ? uploader_type.CLINIC : uploader_type.USER;
    const expiresAt = body.expiresAt
      ? new Date(body.expiresAt)
      : new Date(Date.now() + (body.durationDays ?? 30) * 24 * 60 * 60 * 1000);
    if (expiresAt.getTime() <= Date.now()) throw new BadRequestException('Expiry must be in the future');
    const perms = await this.permissionService.shareDocuments({
      documentIds: body.documentIds,
      granteeId: body.granteeId,
      granteeType,
      permission: body.permission as any,
      expiresAt,
      purpose: body.purpose,
      patientId: await this.authz.patientUserIdFor(body.documentIds),
    }, c.sub);
    return this.presenter.presentPermissions(perms);
  }

  @Get('logs')
  async getAccessLogs(@Req() req: Request, @Query('userId') userId?: string) {
    const id = this.assertSelfOrAdmin(req, userId);
    const logs = await this.accessLogRepository.findByUser(id);
    return logs.map((log) => ({
      id: log.id,
      documentId: log.documentId,
      documentTitle: log.document?.title || null,
      documentType: log.document?.documentType || null,
      patientName: log.document?.user
        ? `${log.document.user.firstName || ''} ${log.document.user.lastName || ''}`.trim() || null
        : null,
      accessType: log.accessType,
      accessedAt: log.accessedAt,
      wasAuthorized: log.wasAuthorized,
      ipAddress: log.ipAddress,
      location: log.location,
      durationSeconds: log.durationSeconds,
      denialReason: log.denialReason,
      wasWatermarked: log.wasWatermarked,
    }));
  }

  // ── Emergency access ─────────────────────────────────────────────

  @Post('emergency-access/initiate')
  @Roles(role_type.DOCTOR, role_type.CLINIC_OWNER, role_type.CLINIC_ADMIN, role_type.ADMIN, role_type.SUPER_ADMIN)
  async initiateEmergencyAccess(@Req() req: Request, @Body() body: EmergencyAccessDto) {
    const c = this.caller(req);
    const forwarded = req.headers['x-forwarded-for'];
    const clientIp =
      (typeof forwarded === 'string' ? forwarded.split(',')[0]?.trim() : null) ||
      req.socket?.remoteAddress ||
      req.ip ||
      'unknown';
    // Audit trail must be trustworthy: never take the IP or the actor from the client.
    body.ipAddress = clientIp;
    body.accessedBy = c.sub;
    const result = await this.emergencyAccessService.initiateEmergencyAccess(body);

    // The patient is always told when someone breaks the glass on their record.
    const patientUser: { user_id: string }[] = await this.dataSource.query(
      `SELECT COALESCE(p.user_id, u.id) AS user_id FROM (SELECT $1::uuid AS pid) x
       LEFT JOIN patient p ON p.id = x.pid
       LEFT JOIN "user" u ON u.id = x.pid
       LIMIT 1`,
      [body.patientId],
    ).catch(() => []);
    const recipient = patientUser[0]?.user_id;
    if (recipient && recipient !== c.sub) {
      await this.notifyRecipients('document.emergency_access', [recipient],
        { accessorName: await this.callerName(c), count: body.documentIds.length },
        { documentId: body.documentIds[0], url: '/User/accessRequests?tab=emergency' });
      await this.emergencyRepo.markPatientNotified?.(result.access.id).catch?.(() => undefined);
    }
    return result;
  }

  /** Emergency accesses I performed (doctor side). */
  @Get('emergency-access/my')
  async getMyEmergencyAccesses(@Req() req: Request, @Query('userId') userId?: string) {
    const id = this.assertSelfOrAdmin(req, userId);
    return this.presenter.presentEmergency(await this.emergencyAccessService.getByUser(id));
  }

  /** Emergency accesses performed on my record (patient side). */
  @Get('emergency-access/patient')
  async getEmergencyOnMyRecord(@Req() req: Request) {
    const c = this.caller(req);
    const rows = await this.emergencyRepo.findByPatientUser(c.sub);
    return this.presenter.presentEmergency(rows);
  }

  @Get('emergency-access/pending-review')
  @Roles(role_type.ADMIN, role_type.SUPER_ADMIN)
  async getEmergencyPendingReviews(@Req() req: Request) {
    this.assertAdmin(req);
    return this.presenter.presentEmergency(await this.emergencyAccessService.getPendingReviews());
  }

  @Post('emergency-access/:id/review')
  @Roles(role_type.ADMIN, role_type.SUPER_ADMIN)
  async reviewEmergencyAccess(
    @Req() req: Request,
    @Param('id') accessId: string,
    @Body('reviewStatus') reviewStatus: string,
    @Body('reviewNotes') reviewNotes?: string,
  ) {
    this.assertAdmin(req);
    await this.emergencyAccessService.reviewEmergencyAccess(accessId, {
      reviewedBy: this.caller(req).sub,
      reviewStatus: reviewStatus as any,
      reviewNotes,
    });
    return { message: 'Emergency access reviewed' };
  }

  // ── Security / compliance (platform admins) ──────────────────────

  @Get('security/events')
  @Roles(role_type.ADMIN, role_type.SUPER_ADMIN)
  async getSecurityEvents(@Req() req: Request) {
    this.assertAdmin(req);
    return this.securityMonitoringService.getSecurityEvents({});
  }

  @Get('security/events/:id')
  @Roles(role_type.ADMIN, role_type.SUPER_ADMIN)
  async getSecurityEvent(@Req() req: Request, @Param('id') eventId: string) {
    this.assertAdmin(req);
    return this.securityMonitoringService.getSecurityEventById(eventId);
  }

  @Get('security/user/:userId/risk-score')
  @Roles(role_type.ADMIN, role_type.SUPER_ADMIN)
  async getUserRiskScore(@Req() req: Request, @Param('userId') userId: string) {
    this.assertAdmin(req);
    return { userId, riskScore: await this.securityMonitoringService.calculateUserRiskScore(userId) };
  }

  @Post('compliance/reports/generate')
  @Roles(role_type.ADMIN, role_type.SUPER_ADMIN)
  async generateComplianceReport(@Req() req: Request, @Body() body: ComplianceReportDto) {
    this.assertAdmin(req);
    return this.complianceService.generateComplianceReport(body);
  }

  @Get('compliance/reports')
  @Roles(role_type.ADMIN, role_type.SUPER_ADMIN)
  async listComplianceReports(@Req() req: Request) {
    this.assertAdmin(req);
    return this.complianceService.listReports();
  }

  @Get('compliance/reports/:id')
  @Roles(role_type.ADMIN, role_type.SUPER_ADMIN)
  async getComplianceReport(@Req() req: Request, @Param('id') reportId: string) {
    this.assertAdmin(req);
    return this.complianceService.getReportById(reportId);
  }

  // ── Consent (the patient manages their own consents) ─────────────

  @Post('consent/record')
  async recordConsent(@Req() req: Request, @Body() body: RecordConsentDto) {
    this.assertSelfOrAdmin(req, (body as any).patientId);
    return this.consentManagementService.recordConsent(body);
  }

  @Get('consent/patient/:patientId')
  async getPatientConsents(@Req() req: Request, @Param('patientId') patientId: string) {
    const id = this.assertSelfOrAdmin(req, patientId);
    return this.consentManagementService.getPatientConsents(id);
  }

  @Post('consent/:id/revoke')
  async revokeConsent(@Req() req: Request, @Param('id') consentId: string, @Body('reason') reason: string) {
    const consents = await this.consentManagementService.getPatientConsents(this.caller(req).sub);
    if (!this.authz.isPlatformAdmin(this.caller(req)) && !consents.some((x: any) => x.id === consentId)) {
      throw new ForbiddenException('Not your consent');
    }
    await this.consentManagementService.revokeConsent(consentId, reason);
    return { message: 'Consent revoked' };
  }

  @Get('consent/verify')
  async verifyConsent(@Req() req: Request, @Query('patientId') patientId: string, @Query('purpose') purpose: string) {
    this.assertSelfOrAdmin(req, patientId);
    const hasConsent = await this.consentManagementService.verifyConsent(patientId, purpose);
    return { patientId, purpose, hasConsent };
  }

  // ── Parameterized routes MUST come last ─────────────────────────

  @Post('grant')
  async grantPermission(@Req() req: Request, @Body() body: GrantPermissionDto) {
    const c = this.caller(req);
    await this.authz.assertControlsDocuments(c, [body.documentId]);
    return this.permissionService.grantPermission({ ...body, grantedById: c.sub });
  }

  @Post('bulk-grant')
  async bulkGrant(@Req() req: Request, @Body() body: BulkGrantPermissionDto) {
    const c = this.caller(req);
    await this.authz.assertControlsDocuments(c, body.grants.map((g) => g.documentId));
    return this.permissionService.bulkGrantPermission({
      ...body,
      grants: body.grants.map((g) => ({ ...g, grantedById: c.sub })),
    });
  }

  @Post(':id/delegate')
  async delegatePermission(@Req() req: Request, @Param('id', ParseUUIDPipe) permissionId: string, @Body() body: DelegatePermissionDto) {
    const c = this.caller(req);
    const source = await this.permissionService.getPermissionById(permissionId);
    if (source.granteeId !== c.sub) throw new ForbiddenException('Only the grantee can delegate');
    return this.permissionService.delegatePermission({ ...body, permissionId, delegatedById: c.sub });
  }

  private async assertCanManagePermission(req: Request, permissionId: string, allowGrantee = false) {
    const c = this.caller(req);
    const p = await this.permissionService.getPermissionById(permissionId);
    if (p.grantedById === c.sub) return { c, p };
    if (allowGrantee && p.granteeId === c.sub) return { c, p };
    if (await this.authz.controlsDocuments(c, [p.documentId])) return { c, p };
    throw new ForbiddenException('You cannot manage this permission');
  }

  @Patch(':id/extend')
  async extendPermission(@Req() req: Request, @Param('id', ParseUUIDPipe) permissionId: string, @Body('newExpiryDate') newExpiryDate: string) {
    await this.assertCanManagePermission(req, permissionId);
    const d = new Date(newExpiryDate);
    if (isNaN(d.getTime()) || d.getTime() <= Date.now()) throw new BadRequestException('Invalid expiry date');
    await this.permissionService.extendPermission(permissionId, d);
    return { message: 'Permission extended' };
  }

  @Delete(':id/revoke')
  async revokePermission(@Req() req: Request, @Param('id', ParseUUIDPipe) permissionId: string, @Body('reason') reason: string) {
    // The grantee may also give up an access they no longer need.
    const { c } = await this.assertCanManagePermission(req, permissionId, true);
    await this.permissionService.revokePermission(permissionId, c.sub, reason);
    return { message: 'Permission revoked' };
  }

  @Get(':id')
  async getPermissionById(@Req() req: Request, @Param('id', ParseUUIDPipe) permissionId: string) {
    const { p } = await this.assertCanManagePermission(req, permissionId, true);
    const [presented] = await this.presenter.presentPermissions([p]);
    return presented;
  }

  @Get(':id/chain')
  async getPermissionChain(@Req() req: Request, @Param('id', ParseUUIDPipe) permissionId: string) {
    await this.assertCanManagePermission(req, permissionId, true);
    return this.presenter.presentPermissions(await this.permissionService.getPermissionChain(permissionId));
  }

  @Get(':id/audit-log')
  async getPermissionAuditLog(@Req() req: Request, @Param('id', ParseUUIDPipe) permissionId: string) {
    await this.assertCanManagePermission(req, permissionId, true);
    return this.accessLogRepository.findByPermission(permissionId);
  }

  @Post(':id/policy')
  async createPolicy(@Req() req: Request, @Param('id', ParseUUIDPipe) permissionId: string, @Body() body: AccessPolicyDto) {
    const { c } = await this.assertCanManagePermission(req, permissionId);
    return this.accessPolicyRepository.upsertPolicy(permissionId, { ...body, createdAt: new Date(), createdBy: c.sub });
  }

  @Patch(':id/policy')
  async updatePolicy(@Req() req: Request, @Param('id', ParseUUIDPipe) permissionId: string, @Body() body: AccessPolicyDto) {
    await this.assertCanManagePermission(req, permissionId);
    return this.accessPolicyRepository.upsertPolicy(permissionId, body);
  }

  @Get(':id/policy')
  async getPolicy(@Req() req: Request, @Param('id', ParseUUIDPipe) permissionId: string) {
    await this.assertCanManagePermission(req, permissionId, true);
    return this.accessPolicyRepository.findByPermissionId(permissionId);
  }

  @Delete(':id/policy')
  async deletePolicy(@Req() req: Request, @Param('id', ParseUUIDPipe) permissionId: string) {
    await this.assertCanManagePermission(req, permissionId);
    await this.accessPolicyRepository.deactivate(permissionId);
    return { message: 'Policy deactivated' };
  }
}
