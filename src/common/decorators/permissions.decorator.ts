import { SetMetadata } from '@nestjs/common';
import { staff_permission } from '../enum/all.enum';

export const PERMISSIONS_KEY = 'permissions';
export const Permissions = (...permissions: staff_permission[]) =>
  SetMetadata(PERMISSIONS_KEY, permissions);
