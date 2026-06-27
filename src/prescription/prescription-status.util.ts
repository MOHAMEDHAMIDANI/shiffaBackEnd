import { prescription_status } from 'src/common/enum/all.enum';

/** Statuses that allow pharmacy/clinic dispensing workflows. */
export const DISPENSABLE_PRESCRIPTION_STATUSES: prescription_status[] = [
  prescription_status.ACTIVE,
  prescription_status.FINALIZED,
  prescription_status.REFILLED,
  prescription_status.PARTIALLY_FILLED,
];

export function isPrescriptionDispensable(
  status: prescription_status,
): boolean {
  return DISPENSABLE_PRESCRIPTION_STATUSES.includes(status);
}
