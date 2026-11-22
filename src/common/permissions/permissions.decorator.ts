import { SetMetadata } from '@nestjs/common';
import { Permission } from './permissions.map';

// Distinct key: 'permissions' is used by the staff-permission guard (common/guards/permissions.guard.ts)
export const PERMISSIONS_KEY = 'role_permissions';
export const Permissions = (...permissions: Permission[]) =>
  SetMetadata(PERMISSIONS_KEY, permissions);
