import {
	BadRequestException,
	Body,
	Controller,
	Delete,
	Get,
	Param,
	Patch,
	Post,
	Query,
	UseGuards,
} from '@nestjs/common';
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

@Controller('permissions')
@UseGuards(AuthGuard)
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
	async getMyRequests(@Query('userId') userId: string) {
		return this.permissionService.getMyRequests(userId);
	}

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
		await this.permissionService.revokePermission(permissionId, revokedBy, reason);
		return { message: 'Permission revoked' };
	}

	@Get('user/:userId')
	async getUserPermissions(@Param('userId') userId: string) {
		return this.permissionService.getUserPermissions(userId);
	}

	@Get('document/:documentId')
	async getDocumentPermissions(@Param('documentId') documentId: string) {
		return this.permissionService.getDocumentPermissions(documentId);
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

	@Post('/emergency-access/initiate')
	async initiateEmergencyAccess(@Body() body: EmergencyAccessDto) {
		return this.emergencyAccessService.initiateEmergencyAccess(body);
	}

	@Get('/emergency-access/pending-review')
	async getEmergencyPendingReviews() {
		return this.emergencyAccessService.getPendingReviews();
	}

	@Post('/emergency-access/:id/review')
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

	@Get('/security/events')
	async getSecurityEvents() {
		return this.securityMonitoringService.getSecurityEvents({});
	}

	@Get('/security/events/:id')
	async getSecurityEvent(@Param('id') eventId: string) {
		return this.securityMonitoringService.getSecurityEventById(eventId);
	}

	@Get('/security/user/:userId/risk-score')
	async getUserRiskScore(@Param('userId') userId: string) {
		return {
			userId,
			riskScore: await this.securityMonitoringService.calculateUserRiskScore(userId),
		};
	}

	@Post('/compliance/reports/generate')
	async generateComplianceReport(@Body() body: ComplianceReportDto) {
		return this.complianceService.generateComplianceReport(body);
	}

	@Get('/compliance/reports')
	async listComplianceReports() {
		return this.complianceService.listReports();
	}

	@Get('/compliance/reports/:id')
	async getComplianceReport(@Param('id') reportId: string) {
		return this.complianceService.getReportById(reportId);
	}

	@Post('/consent/record')
	async recordConsent(@Body() body: RecordConsentDto) {
		return this.consentManagementService.recordConsent(body);
	}

	@Get('/consent/patient/:patientId')
	async getPatientConsents(@Param('patientId') patientId: string) {
		return this.consentManagementService.getPatientConsents(patientId);
	}

	@Post('/consent/:id/revoke')
	async revokeConsent(
		@Param('id') consentId: string,
		@Body('reason') reason: string,
	) {
		await this.consentManagementService.revokeConsent(consentId, reason);
		return { message: 'Consent revoked' };
	}

	@Get('/consent/verify')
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
}
