import { extractAlgerianDigits } from 'src/common/utils/phone.util';

/** What the owner typed to reach a doctor: an e-mail, or a phone number in any usual format. */
export interface DoctorContact {
  email: string | null;
  /** The 9 subscriber digits, the same whatever the format (0550 12 34 56, +213 550…). */
  phoneDigits: string | null;
  /** Stored on the request. */
  code: string;
}

export function parseDoctorContact(raw: string | null | undefined): DoctorContact {
  const text = String(raw ?? '').trim().toLowerCase();
  if (text.includes('@')) return { email: text, phoneDigits: null, code: text };
  const digits = extractAlgerianDigits(text);
  return { email: null, phoneDigits: digits, code: digits ? `213${digits}` : text };
}

/** Does a request written for `code` concern this account? */
export function contactMatches(code: string, user: { email?: string | null; phoneNumber?: string | null }): boolean {
  const c = parseDoctorContact(code);
  if (c.email) return !!user.email && user.email.trim().toLowerCase() === c.email;
  return !!c.phoneDigits && extractAlgerianDigits(user.phoneNumber) === c.phoneDigits;
}
