import { SetMetadata } from '@nestjs/common';

export const SCOPE_KEY = 'facilityScope';

/**
 * What a request value identifies. Each kind resolves to the facility
 * (clinic or branch) that owns it — see ScopeResolver.
 */
export type ScopeKind =
  | 'clinic' // a clinic id OR a branch id
  | 'department'
  | 'service_member' // → its service (department)
  | 'facility_closure'
  | 'queue_target' // a hospital service id, or an internal lab / radiology clinic id
  | 'ward'
  | 'room'
  | 'bed'
  | 'bed_assignment'
  | 'queue_session'
  | 'queue_ticket' // also passes for the ticket's own patient account
  | 'priority_category'
  | 'service_request'
  | 'medication_schedule'
  | 'stock_item'
  | 'staff'
  | 'doctor_leave'
  | 'prescription_template'
  | 'prescription' // also passes for its doctor and its patient account
  | 'prescription_item' // also passes for the prescription's doctor
  | 'note'
  | 'appointment' // also passes for the appointment's own doctor
  | 'appointment_slot' // also passes for the slot's own doctor
  // the doctor themself, or a manager (level manage) / member (level access) of one of their facilities
  | 'doctor'
  | 'print_config' // → its doctor, then the 'doctor' rule
  // patient-owned resources — checked with the patient rules (see `patient`)
  | 'patient'
  | 'patient_record'
  | 'patient_document'
  | 'patient_visit'
  | 'patient_note'
  | 'patient_user'
  | 'patient_letter';

export interface ScopeRule {
  kind: ScopeKind;
  /**
   * Where the id is read from (default: param). 'context' = the facility that
   * @GetUserClinicId() would pick (token → x-clinic-id header → ?clinicId);
   * values not coming from the signed token are verified.
   */
  in?: 'param' | 'query' | 'body' | 'context';
  /** Name of the param / query / body field (default: 'id', or 'clinicId' for kind 'clinic') */
  key?: string;
  /** access = any member of the facility; manage = owner / clinic admin (default: access) */
  level?: 'access' | 'manage';
  /** For patient_* kinds: required patient access (default: read) */
  patient?: 'read' | 'contribute' | 'clinical' | 'manage';
  /** Skip the rule when the value is absent (default: absent = denied) */
  optional?: boolean;
}

/**
 * Facility scoping: the caller must belong to the facility that owns the
 * resource the request points at (branch-scoped staff to that branch).
 * Enforced globally by ScopeGuard; all rules must pass (class-level rules are
 * combined with method-level ones). Platform admins pass.
 *
 *   @Scope({ kind: 'clinic', key: 'clinicId' })
 *   @Scope({ kind: 'bed', key: 'id', level: 'manage' })
 */
export const Scope = (...rules: ScopeRule[]) => SetMetadata(SCOPE_KEY, rules);
