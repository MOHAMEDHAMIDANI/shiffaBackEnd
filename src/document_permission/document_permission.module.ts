import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { JwtModule } from '@nestjs/jwt';
import { ConfigModule } from '@nestjs/config';
import { AccessPolicyRepository } from './access_policy.repository';
import { AccessControlService } from './access_control.service';
import { ComplianceReportRepository } from './compliance_report.repository';
import { ComplianceService } from './compliance.service';
import { ConsentManagementService } from './consent_management.service';
import { DocumentAccessLogRepository } from './document_access_log.repository';
import { DocumentPermissionController } from './document_permission.controller';
import { DocumentPermissionRepository } from './document_permission.repository';
import { DocumentPermissionService } from './document_permission.service';
import { EmergencyAccessRepository } from './emergency_access.repository';
import { EmergencyAccessService } from './emergency_access.service';
import { DocumentAccessGuard } from './guards/document-access.guard';
import { AuditInterceptor } from './interceptors/audit.interceptor';
import { PermissionRequestRepository } from './permission_request.repository';
import { PatientConsentRepository } from './patient_consent.repository';
import { SecurityEventRepository } from './security_event.repository';
import { SecurityMonitoringService } from './security_monitoring.service';
import { AccessPolicyEntity } from './entity/access_policy.entity';
import { ComplianceReportEntity } from './entity/compliance_report.entity';
import { DocumentAccessLogEntity } from './entity/document_access_log.entity';
import { DocumentPermissionEntity } from './entity/document_permission.entity';
import { EmergencyAccessEntity } from './entity/emergency_access.entity';
import { PatientConsentEntity } from './entity/patient_consent.entity';
import { PermissionRequestEntity } from './entity/permission_request.entity';
import { SecurityEventEntity } from './entity/security_event.entity';
import { MedicalDocumentEntity } from 'src/medical_document/entity/medical_document.entity';
import { PermissionScheduler } from './schedulers/permission.scheduler';
import { PermissionAuthzService } from './permission-authz.service';
import { PermissionPresenterService } from './permission-presenter.service';

@Module({
  imports: [
    TypeOrmModule.forFeature([
      DocumentPermissionEntity,
      DocumentAccessLogEntity,
      AccessPolicyEntity,
      SecurityEventEntity,
      EmergencyAccessEntity,
      PermissionRequestEntity,
      ComplianceReportEntity,
      PatientConsentEntity,
      MedicalDocumentEntity,
    ]),
    JwtModule.register({}),
    ConfigModule,
  ],
  controllers: [DocumentPermissionController],
  providers: [
    DocumentPermissionService,
    DocumentPermissionRepository,
    DocumentAccessLogRepository,
    AccessPolicyRepository,
    PermissionRequestRepository,
    SecurityEventRepository,
    EmergencyAccessRepository,
    ComplianceReportRepository,
    PatientConsentRepository,
    AccessControlService,
    SecurityMonitoringService,
    EmergencyAccessService,
    ComplianceService,
    ConsentManagementService,
    PermissionScheduler,
    PermissionAuthzService,
    PermissionPresenterService,
    DocumentAccessGuard,
    AuditInterceptor,
  ],
  exports: [
    DocumentPermissionService,
    PermissionAuthzService,
    PermissionPresenterService,
    AccessControlService,
    SecurityMonitoringService,
    DocumentAccessGuard,
    AuditInterceptor,
  ],
})
export class DocumentPermissionModule {}
