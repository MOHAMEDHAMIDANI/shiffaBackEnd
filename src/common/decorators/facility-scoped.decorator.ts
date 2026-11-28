import { SetMetadata } from '@nestjs/common';

/**
 * Marks a controller (or route) whose handlers check the caller against the facility in the
 * URL themselves (membership + staff permission, e.g. LabScopeService + hasFacilityPermission).
 * Read by the security audit so these routes are not reported as unprotected.
 */
export const FACILITY_SCOPED_KEY = 'facility_scoped';
export const FacilityScoped = () => SetMetadata(FACILITY_SCOPED_KEY, true);
