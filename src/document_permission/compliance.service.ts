import { Injectable } from '@nestjs/common';
import { ComplianceReportDto } from './dto/compliance-report.dto';
import { ComplianceReportRepository } from './compliance_report.repository';
import { DocumentAccessLogRepository } from './document_access_log.repository';
import { DocumentPermissionRepository } from './document_permission.repository';
import { EmergencyAccessRepository } from './emergency_access.repository';
import { SecurityEventRepository } from './security_event.repository';
import { ComplianceReportEntity } from './entity/compliance_report.entity';

@Injectable()
export class ComplianceService {
  constructor(
    private readonly complianceReportRepository: ComplianceReportRepository,
    private readonly documentPermissionRepository: DocumentPermissionRepository,
    private readonly accessLogRepository: DocumentAccessLogRepository,
    private readonly securityEventRepository: SecurityEventRepository,
    private readonly emergencyAccessRepository: EmergencyAccessRepository,
  ) {}

  async generateComplianceReport(
    params: ComplianceReportDto,
  ): Promise<ComplianceReportEntity> {
    const now = new Date();
    const [
      totalPermissions,
      activePermissions,
      expiredPermissions,
      revokedPermissions,
      totalAccesses,
      uniqueUsers,
      authorizedAccesses,
      unauthorizedAttempts,
      uniqueDocuments,
      averageAccessDuration,
      totalEvents,
      criticalEvents,
      highSeverityEvents,
      resolvedEvents,
      pendingReview,
      emergencyAccesses,
    ] = await Promise.all([
      this.documentPermissionRepository.countTotal(),
      this.documentPermissionRepository.countActive(),
      this.documentPermissionRepository.countExpired(now),
      this.documentPermissionRepository.countRevoked(),
      this.accessLogRepository.countTotal(),
      this.accessLogRepository.countDistinctUsers(),
      this.accessLogRepository.countAuthorized(),
      this.accessLogRepository.countUnauthorized(),
      this.accessLogRepository.countDistinctDocuments(),
      this.accessLogRepository.averageDurationSeconds(),
      this.securityEventRepository.countTotal(),
      this.securityEventRepository.countBySeverity('CRITICAL'),
      this.securityEventRepository.countBySeverity('HIGH'),
      this.securityEventRepository.countReviewed(),
      this.securityEventRepository.countPendingReview(),
      this.emergencyAccessRepository.countTotal(),
    ]);

    return this.complianceReportRepository.createReport({
      reportType: params.reportType,
      periodStart: new Date(params.periodStart),
      periodEnd: new Date(params.periodEnd),
      generatedBy: params.generatedBy,
      summary: {
        totalDocuments: uniqueDocuments,
        totalPermissions,
        activePermissions,
        expiredPermissions,
        revokedPermissions,
      },
      accessStatistics: {
        totalAccesses,
        uniqueUsers,
        authorizedAccesses,
        unauthorizedAttempts,
        emergencyAccesses,
        averageAccessDuration,
      },
      securityEvents: {
        totalEvents,
        criticalEvents,
        highSeverityEvents,
        resolvedEvents,
        pendingReview,
      },
      violations: [],
      recommendations: params.includeRecommendations
        ? [
            'Review access policies quarterly',
            'Enable MFA for sensitive documents',
          ]
        : [],
      complianceStatus: 'COMPLIANT',
    });
  }

  async listReports(): Promise<ComplianceReportEntity[]> {
    return this.complianceReportRepository.listReports();
  }

  async getReportById(
    reportId: string,
  ): Promise<ComplianceReportEntity | null> {
    return this.complianceReportRepository.findById(reportId);
  }
}
