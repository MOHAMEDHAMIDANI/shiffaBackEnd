import { Test, TestingModule } from '@nestjs/testing';
import { PermissionAuditLogService } from './permission_audit_log.service';

describe('PermissionAuditLogService', () => {
  let service: PermissionAuditLogService;

  beforeEach(async () => {
    const module: TestingModule = await Test.createTestingModule({
      providers: [PermissionAuditLogService],
    }).compile();

    service = module.get<PermissionAuditLogService>(PermissionAuditLogService);
  });

  it('should be defined', () => {
    expect(service).toBeDefined();
  });
});
