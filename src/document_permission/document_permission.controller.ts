import {
  BadRequestException,
  Body,
  Controller,
  Delete,
  ForbiddenException,
  Get,
  Param,
  Patch,
  Post,
  Query,
  Req,
  UseGuards,
} from '@nestjs/common';
import { Request } from 'express';
import { AccessPolicyRepository } from './access_policy.repository';
import { ComplianceService } from './compliance.service';
import { ConsentManagementService } from './consent_management.service';
import { DocumentAccessLogRepository } from './document_access_log.repository';
import { DocumentPermissionService } from './document_permission.service';
import { EmergencyAccessService } from './emergency_access.service';
import { SecurityMonitoringService } from './security_monitoring.service';
import { AccessPolicyDto } from './dto/access-policy.dto';
import { BulkGrantPermissionDto } from './dto/bulk-grant-permission.dto';
import { ComplianceReportDto } from './dto/compliance-report.dto';
import { DelegatePermissionDto } from './dto/delegate-permission.dto';
import { EmergencyAccessDto } from './dto/emergency-access.dto';
import { GrantPermissionDto } from './dto/grant-permission.dto';
import { RecordConsentDto } from './dto/record-consent.dto';
import { RequestPermissionDto } from './dto/request-permission.dto';
import { AuthGuard } from 'src/auth/auth.guard';
import { RolesGuard } from 'src/common/guards/roles.guard';
import { Roles } from 'src/common/decorators/roles.decorator';
import { role_type } from 'src/common/enum/all.enum';

@Controller('permissions')
@UseGuards(AuthGuard, RolesGuard)
export class DocumentPermissionController {
  constructor(
    private readonly permissionService: DocumentPermissionService,
    private readonly accessPolicyRepository: AccessPolicyRepository,
    private readonly accessLogRepository: DocumentAccessLogRepository,
    private readonly emergencyAccessService: EmergencyAccessService,
    private readonly securityMonitoringService: SecurityMonitoringService,
    private readonly complianceService: ComplianceService,
    private readonly consentManagementService: ConsentManagementService,
  ) {}

  /** Verify the authenticated user owns the requested resource or has an elevated role */
  private assertOwnershipOrRole(req: Request, targetUserId: string): void {
    const caller = req.user?.sub;
    const role = req.user?.role;
    if (caller === targetUserId) return;
    // Owners/admins/doctors may view permission data for other users in clinic context
    if (
      [
        'DOCTOR',
        'CLINIC',
        'ADMIN',
        'SUPER_ADMIN',
        'CLINIC_OWNER',
        'CLINIC_ADMIN',
      ].includes(role as string)
    ) {
      return;
    }
    throw new ForbiddenException('You can only access your own data');
  }

  @Post('request')
  async requestPermission(@Body() body: RequestPermissionDto) {
    return this.permissionService.requestPermission(body);
  }

  @Post('request/:requestId/approve')
  async approveRequest(
    @Param('requestId') requestId: string,
    @Body('approvedBy') approvedBy: string,
    @Body('responseNote') responseNote?: string,
  ) {
    return this.permissionService.approvePermissionRequest(
      requestId,
      approvedBy,
      responseNote,
    );
  }

  @Post('request/:requestId/deny')
  async denyRequest(
    @Param('requestId') requestId: string,
    @Body('respondedBy') respondedBy: string,
    @Body('responseNote') responseNote?: string,
  ) {
    return this.permissionService.denyPermissionRequest(
      requestId,
      respondedBy,
      responseNote,
    );
  }

  @Get('requests/pending')
  async getPendingRequests() {
    return this.permissionService.getPendingRequests();
  }

  @Get('requests/my-requests')
  async getMyRequests(@Req() req: Request, @Query('userId') userId: string) {
    this.assertOwnershipOrRole(req, userId);
    return this.permissionService.getMyRequests(userId);
  }

  @Get('user/:userId')
  async getUserPermissions(
    @Req() req: Request,
    @Param('userId') userId: string,
  ) {
    this.assertOwnershipOrRole(req, userId);
    return this.permissionService.getUserPermissions(userId);
  }

  @Get('patient/:patientId')
  async getPatientPermissions(
    @Req() req: Request,
    @Param('patientId') patientId: string,
  ) {
    this.assertOwnershipOrRole(req, patientId);
    return this.permissionService.getPatientPermissions(patientId);
  }

  @Get('requests/patient/:patientId')
  async getPatientRequests(
    @Req() req: Request,
    @Param('patientId') patientId: string,
  ) {
    this.assertOwnershipOrRole(req, patientId);
    return this.permissionService.getRequestsForPatient(patientId);
  }

  @Get('requests/patient/:patientId/pending')
  async getPendingPatientRequests(
    @Req() req: Request,
    @Param('patientId') patientId: string,
  ) {
    this.assertOwnershipOrRole(req, patientId);
    return this.permissionService.getPendingRequestsForPatient(patientId);
  }

  @Get('document/:documentId')
  async getDocumentPermissions(@Param('documentId') documentId: string) {
    return this.permissionService.getDocumentPermissions(documentId);
  }

  @Get('logs')
  async getAccessLogs(@Req() req: Request, @Query('userId') userId: string) {
    if (!userId) {
      throw new BadRequestException('userId query parameter is required');
    }
    this.assertOwnershipOrRole(req, userId);
    const logs = await this.accessLogRepository.findByUser(userId);
    // Map to include document title and patient name, excluding sensitive fields
    return logs.map((log) => ({
      id: log.id,
      documentId: log.documentId,
      documentTitle: log.document?.title || null,
      patientName: log.document?.user
        ? `${log.document.user.firstName || ''} ${log.document.user.lastName || ''}`.trim() ||
          null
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

  @Post('emergency-access/initiate')
  @Roles(
    role_type.DOCTOR,
    role_type.CLINIC_OWNER,
    role_type.CLINIC_ADMIN,
    role_type.ADMIN,
    role_type.SUPER_ADMIN,
  )
  async initiateEmergencyAccess(
    @Req() req: Request,
    @Body() body: EmergencyAccessDto,
  ) {
    const forwarded = req.headers['x-forwarded-for'];
    const clientIp =
      (typeof forwarded === 'string' ? forwarded.split(',')[0]?.trim() : null) ||
      req.socket?.remoteAddress ||
      req.ip ||
      '127.0.0.1';

    if (!body.ipAddress || body.ipAddress === '0.0.0.0') {
      body.ipAddress = clientIp;
    }
    return this.emergencyAccessService.initiateEmergencyAccess(body);
  }

  @Get('emergency-access/my')
  async getMyEmergencyAccesses(
    @Req() req: Request,
    @Query('userId') userId: string,
  ) {
    if (!userId) {
      throw new BadRequestException('userId query parameter is required');
    }
    this.assertOwnershipOrRole(req, userId);
    return this.emergencyAccessService.getByUser(userId);
  }

  @Get('emergency-access/pending-review')
  async getEmergencyPendingReviews() {
    return this.emergencyAccessService.getPendingReviews();
  }

  @Post('emergency-access/:id/review')
  async reviewEmergencyAccess(
    @Param('id') accessId: string,
    @Body('reviewedBy') reviewedBy: string,
    @Body('reviewStatus') reviewStatus: string,
    @Body('reviewNotes') reviewNotes?: string,
  ) {
    await this.emergencyAccessService.reviewEmergencyAccess(accessId, {
      reviewedBy,
      reviewStatus: reviewStatus as any,
      reviewNotes,
    });
    return { message: 'Emergency access reviewed' };
  }

  @Get('security/events')
  async getSecurityEvents() {
    return this.securityMonitoringService.getSecurityEvents({});
  }

  @Get('security/events/:id')
  async getSecurityEvent(@Param('id') eventId: string) {
    return this.securityMonitoringService.getSecurityEventById(eventId);
  }

  @Get('security/user/:userId/risk-score')
  async getUserRiskScore(@Param('userId') userId: string) {
    return {
      userId,
      riskScore:
        await this.securityMonitoringService.calculateUserRiskScore(userId),
    };
  }

  @Post('compliance/reports/generate')
  async generateComplianceReport(@Body() body: ComplianceReportDto) {
    return this.complianceService.generateComplianceReport(body);
  }

  @Get('compliance/reports')
  async listComplianceReports() {
    return this.complianceService.listReports();
  }

  @Get('compliance/reports/:id')
  async getComplianceReport(@Param('id') reportId: string) {
    return this.complianceService.getReportById(reportId);
  }

  @Post('consent/record')
  async recordConsent(@Body() body: RecordConsentDto) {
    return this.consentManagementService.recordConsent(body);
  }

  @Get('consent/patient/:patientId')
  async getPatientConsents(@Param('patientId') patientId: string) {
    return this.consentManagementService.getPatientConsents(patientId);
  }

  @Post('consent/:id/revoke')
  async revokeConsent(
    @Param('id') consentId: string,
    @Body('reason') reason: string,
  ) {
    await this.consentManagementService.revokeConsent(consentId, reason);
    return { message: 'Consent revoked' };
  }

  @Get('consent/verify')
  async verifyConsent(
    @Query('patientId') patientId: string,
    @Query('purpose') purpose: string,
  ) {
    const hasConsent = await this.consentManagementService.verifyConsent(
      patientId,
      purpose,
    );
    return { patientId, purpose, hasConsent };
  }

  // ── Parameterized routes MUST come last ─────────────────────────

  @Post('grant')
  async grantPermission(@Body() body: GrantPermissionDto) {
    return this.permissionService.grantPermission(body);
  }

  @Post('bulk-grant')
  async bulkGrant(@Body() body: BulkGrantPermissionDto) {
    return this.permissionService.bulkGrantPermission(body);
  }

  @Post(':id/delegate')
  async delegatePermission(
    @Param('id') permissionId: string,
    @Body() body: DelegatePermissionDto,
  ) {
    return this.permissionService.delegatePermission({
      ...body,
      permissionId,
    });
  }

  @Patch(':id/extend')
  async extendPermission(
    @Param('id') permissionId: string,
    @Body('newExpiryDate') newExpiryDate: string,
  ) {
    await this.permissionService.extendPermission(
      permissionId,
      new Date(newExpiryDate),
    );
    return { message: 'Permission extended' };
  }

  @Delete(':id/revoke')
  async revokePermission(
    @Param('id') permissionId: string,
    @Body('revokedBy') revokedBy: string,
    @Body('reason') reason: string,
  ) {
    await this.permissionService.revokePermission(
      permissionId,
      revokedBy,
      reason,
    );
    return { message: 'Permission revoked' };
  }

  @Get(':id')
  async getPermissionById(@Param('id') permissionId: string) {
    return this.permissionService.getPermissionById(permissionId);
  }

  @Get(':id/chain')
  async getPermissionChain(@Param('id') permissionId: string) {
    return this.permissionService.getPermissionChain(permissionId);
  }

  @Get(':id/audit-log')
  async getPermissionAuditLog(@Param('id') permissionId: string) {
    return this.accessLogRepository.findByPermission(permissionId);
  }

  @Post(':id/policy')
  async createPolicy(
    @Param('id') permissionId: string,
    @Body() body: AccessPolicyDto,
  ) {
    if (!body.createdBy) {
      throw new BadRequestException('createdBy is required');
    }
    return this.accessPolicyRepository.upsertPolicy(permissionId, {
      ...body,
      createdAt: new Date(),
      createdBy: body.createdBy,
    });
  }

  @Patch(':id/policy')
  async updatePolicy(
    @Param('id') permissionId: string,
    @Body() body: AccessPolicyDto,
  ) {
    return this.accessPolicyRepository.upsertPolicy(permissionId, body);
  }

  @Get(':id/policy')
  async getPolicy(@Param('id') permissionId: string) {
    return this.accessPolicyRepository.findByPermissionId(permissionId);
  }

  @Delete(':id/policy')
  async deletePolicy(@Param('id') permissionId: string) {
    await this.accessPolicyRepository.deactivate(permissionId);
    return { message: 'Policy deactivated' };
  }
}
