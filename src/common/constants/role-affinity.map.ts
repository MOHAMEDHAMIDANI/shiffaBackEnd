import { FacilityType, role_type } from 'src/common/enum/all.enum';

/**
 * Defines which staff roles are permitted within each facility type.
 * Used on the backend to validate staff assignment and on the frontend
 * to filter the role dropdown in the "Add Staff" form.
 *
 * Rules:
 *  - CLINIC:     Clinical staff only (doctors, nurses, lab tech for in-house lab)
 *  - PHARMACY:   Pharmacy staff only
 *  - LABORATORY: Lab staff only
 *  - RADIOLOGY:  Radiology staff only
 *  - HOSPITAL:   All roles (superset)
 *
 * RECEPTIONIST and CLINIC_ADMIN are universal — they apply to all facility types.
 */
export const FACILITY_ROLE_AFFINITY: Record<FacilityType, role_type[]> = {
  [FacilityType.CLINIC]: [
    role_type.DOCTOR,
    role_type.NURSE,
    role_type.RECEPTIONIST,
    role_type.CLINIC_ADMIN,
    role_type.LAB_TECHNICIAN, // In-house lab support
  ],

  [FacilityType.PHARMACY]: [
    role_type.PHARMACIST,
    role_type.RECEPTIONIST,
    role_type.CLINIC_ADMIN,
  ],

  [FacilityType.LABORATORY]: [
    role_type.LAB_TECHNICIAN,
    role_type.LAB_OWNER,
    role_type.RECEPTIONIST,
    role_type.CLINIC_ADMIN,
  ],

  [FacilityType.RADIOLOGY]: [
    role_type.RADIOLOGIST,
    role_type.RADIOLOGY_TECHNICIAN,
    role_type.RECEPTIONIST,
    role_type.CLINIC_ADMIN,
  ],

  [FacilityType.HOSPITAL]: [
    // Hospital is a superset — all roles are valid
    role_type.DOCTOR,
    role_type.NURSE,
    role_type.RECEPTIONIST,
    role_type.CLINIC_ADMIN,
    role_type.PHARMACIST,
    role_type.LAB_TECHNICIAN,
    role_type.LAB_OWNER,
    role_type.RADIOLOGIST,
    role_type.RADIOLOGY_TECHNICIAN,
    role_type.OTHER,
  ],
};

/**
 * Check if a given role is allowed in a given facility type.
 */
export function isRoleAllowedInFacility(
  role: role_type,
  facilityType: FacilityType,
): boolean {
  return FACILITY_ROLE_AFFINITY[facilityType]?.includes(role) ?? false;
}
