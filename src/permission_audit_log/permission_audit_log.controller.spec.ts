import { Test, TestingModule } from '@nestjs/testing';
import { PermissionAuditLogController } from './permission_audit_log.controller';

describe('PermissionAuditLogController', () => {
  let controller: PermissionAuditLogController;

  beforeEach(async () => {
    const module: TestingModule = await Test.createTestingModule({
      controllers: [PermissionAuditLogController],
    }).compile();

    controller = module.get<PermissionAuditLogController>(PermissionAuditLogController);
  });

  it('should be defined', () => {
    expect(controller).toBeDefined();
  });
});
