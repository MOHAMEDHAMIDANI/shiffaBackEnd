import { DocumentPermissionService } from '../document_permission.service';
import { permission_type, uploader_type } from 'src/common/enum/all.enum';

const createService = () => {
  const documentPermissionRepository = {
    createPermission: jest.fn(async (payload) => payload),
    findActivePermission: jest.fn(),
    findByGrantee: jest.fn(),
    findByDocument: jest.fn(),
    findDelegationChain: jest.fn(),
    findExpiredBefore: jest.fn(),
    findActivePermissions: jest.fn(),
    countTotal: jest.fn(),
    countActive: jest.fn(),
    countExpired: jest.fn(),
    countRevoked: jest.fn(),
    savePermission: jest.fn(),
    findById: jest.fn(),
  } as any;

  const permissionRequestRepository = {
    createRequest: jest.fn(),
    findById: jest.fn(),
    findPending: jest.fn(),
    findByRequester: jest.fn(),
  } as any;

  const accessPolicyRepository = {} as any;
  const accessLogRepository = {
    countAccessesSince: jest.fn(),
  } as any;

  const eventEmitter = {
    emit: jest.fn(),
  } as any;

  return {
    service: new DocumentPermissionService(
      documentPermissionRepository,
      permissionRequestRepository,
      accessPolicyRepository,
      accessLogRepository,
      eventEmitter,
    ),
    documentPermissionRepository,
  };
};

describe('DocumentPermissionService', () => {
  it('should normalize allowedActions to string[] on grantPermission', async () => {
    const { service, documentPermissionRepository } = createService();

    await service.grantPermission({
      documentId: 'doc-1',
      granteeId: 'user-1',
      granteeType: uploader_type.USER,
      permission: permission_type.VIEW,
      expiresAt: new Date().toISOString(),
      grantedById: 'user-1',
      patientId: 'patient-1',
      allowedActions: [permission_type.VIEW, permission_type.DOWNLOAD] as any,
    });

    const payload =
      documentPermissionRepository.createPermission.mock.calls[0][0];
    expect(payload.allowedActions).toEqual(['VIEW', 'DOWNLOAD']);
  });

  it('should allow access when permission is active and action allowed', async () => {
    const { service, documentPermissionRepository } = createService();

    documentPermissionRepository.findActivePermission.mockResolvedValue({
      id: 'perm-1',
      permission: permission_type.VIEW,
      allowedActions: ['VIEW'],
      requireMfa: false,
      requireDeviceVerification: false,
      watermarkToken: null,
    });

    const decision = await service.checkPermission('user-1', 'doc-1', 'VIEW');
    expect(decision.allowed).toBe(true);
    expect(decision.restrictions?.actionsAllowed).toEqual(['VIEW']);
  });
});
