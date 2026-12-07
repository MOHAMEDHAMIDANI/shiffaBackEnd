import { blood_type } from 'src/common/enum/all.enum';

/**
 * Red-cell donors a patient of `recipient` type can receive from.
 * O- gives to everyone, AB+ receives from everyone.
 */
const DONORS_FOR: Record<string, string[]> = {
  'O-': ['O-'],
  'O+': ['O+', 'O-'],
  'A-': ['A-', 'O-'],
  'A+': ['A+', 'A-', 'O+', 'O-'],
  'B-': ['B-', 'O-'],
  'B+': ['B+', 'B-', 'O+', 'O-'],
  'AB-': ['AB-', 'A-', 'B-', 'O-'],
  'AB+': ['AB+', 'AB-', 'A+', 'A-', 'B+', 'B-', 'O+', 'O-'],
};

/** Normalizes "a+", " O- " … to a blood_type value, or null. */
export function normalizeBloodType(value: unknown): blood_type | null {
  if (typeof value !== 'string') return null;
  const v = value.trim().toUpperCase();
  return (Object.values(blood_type) as string[]).includes(v) ? (v as blood_type) : null;
}

/** Blood types that can donate to `recipient` (empty for an unknown type). */
export function compatibleDonors(recipient: string): string[] {
  return DONORS_FOR[recipient] ?? [];
}
