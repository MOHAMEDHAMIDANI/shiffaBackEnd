/**
 * Algerian phone number normalization utility.
 *
 * Canonical DB format: +213XXXXXXXXX  (E.164, always 13 chars)
 *
 * Accepted inputs:
 *   +213551234567   →  +213551234567
 *    213551234567   →  +213551234567
 *   0551234567      →  +213551234567
 *   551234567       →  +213551234567
 */

const DZ_COUNTRY_CODE = '213';

/**
 * Normalize any Algerian phone number variant to E.164: +213XXXXXXXXX
 * Returns null if the input cannot be normalized.
 */
export function normalizeAlgerianPhone(
  raw: string | null | undefined,
): string | null {
  if (!raw) return null;

  // Strip everything except digits and a leading +
  const stripped = raw.replace(/[^\d+]/g, '');

  let digits: string;

  if (stripped.startsWith('+' + DZ_COUNTRY_CODE)) {
    // +213XXXXXXXXX
    digits = stripped.slice(4); // after +213
  } else if (
    stripped.startsWith(DZ_COUNTRY_CODE) &&
    !stripped.startsWith('+')
  ) {
    // 213XXXXXXXXX (no plus)
    digits = stripped.slice(3); // after 213
  } else if (stripped.startsWith('0')) {
    // 0XXXXXXXXX (local format)
    digits = stripped.slice(1); // after leading 0
  } else if (/^\d{9}$/.test(stripped)) {
    // Raw 9 digits
    digits = stripped;
  } else {
    return null;
  }

  // Valid Algerian mobile subscriber numbers are exactly 9 digits, starting with 5, 6, or 7
  if (!/^[567]\d{8}$/.test(digits)) return null;

  return `${DZ_COUNTRY_CODE}${digits}`;
}

/**
 * Extract the 9 subscriber digits from any Algerian phone format.
 * Returns null if invalid.
 */
export function extractAlgerianDigits(
  raw: string | null | undefined,
): string | null {
  const normalized = normalizeAlgerianPhone(raw);
  if (!normalized) return null;
  return normalized.slice(3); // normalizeAlgerianPhone returns 213XXXXXXXXX (no plus)
}

/**
 * Format a phone number for display: 0X XX XX XX XX
 */
export function formatAlgerianPhoneDisplay(
  raw: string | null | undefined,
): string {
  const digits = extractAlgerianDigits(raw);
  if (!digits) return raw ?? '';
  // 0X XX XX XX XX
  return `${digits[0]} ${digits.slice(1, 3)} ${digits.slice(3, 5)} ${digits.slice(5, 7)} ${digits.slice(7, 9)}`;
}

/**
 * Validate whether a string is (or can be normalized to) a valid Algerian phone number.
 */
export function isValidAlgerianPhone(raw: string | null | undefined): boolean {
  return normalizeAlgerianPhone(raw) !== null;
}
