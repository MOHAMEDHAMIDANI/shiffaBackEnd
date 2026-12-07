import { SetMetadata } from '@nestjs/common';

/**
 * Marks a controller (or route) whose handlers authorize the caller in code
 * before acting: own data only (filtered by req.user.sub), ownership of the
 * resource, or a PatientAccessService check (canAccessOrder, canReadPatient…).
 * `how` names that check, so a reviewer can verify it.
 *
 * Read by the security audit so these routes are not reported as unprotected.
 * It enforces nothing: only put it where every handler it covers really checks.
 */
export const AUTHORIZED_IN_HANDLER_KEY = 'authorized_in_handler';
export const AuthorizedInHandler = (how: string) => SetMetadata(AUTHORIZED_IN_HANDLER_KEY, how);
