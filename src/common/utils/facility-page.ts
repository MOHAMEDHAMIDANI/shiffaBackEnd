import { RESERVED_SUBDOMAINS } from './reserved-subdomains';

/** Generated for internal departments: never shown in an address. */
export const isInternalSubdomain = (s?: string | null) => !s || s.startsWith('internal-');

/**
 * First part of a facility's public address. Some older facilities have an address that is also a
 * page of the site (/radiology opens the staff portal): they are reached under /f/<address>.
 */
export function facilityBasePath(subdomain?: string | null): string | null {
  if (!subdomain || isInternalSubdomain(subdomain)) return null;
  const s = encodeURIComponent(subdomain);
  return RESERVED_SUBDOMAINS.includes(subdomain.toLowerCase()) ? `/f/${s}` : `/${s}`;
}

/**
 * The one public page of a facility on the site. An internal department (lab, radiology, pharmacy
 * of a clinic or a hospital) has its OWN page under its parent's address: never the parent's page.
 */
export function facilityPagePath(f: {
  clinicId: string;
  branchId?: string | null;
  subdomain?: string | null;
  parentClinicId?: string | null;
  parentSubdomain?: string | null;
}): string | null {
  if (f.parentClinicId) {
    const parent = facilityBasePath(f.parentSubdomain);
    return parent ? `${parent}/departments/${f.clinicId}` : null;
  }
  const own = facilityBasePath(f.subdomain);
  if (!own) return null;
  return f.branchId ? `${own}/branches/${f.branchId}` : own;
}
