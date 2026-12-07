import { ERROR_PATTERNS, ERROR_PREFIXES, ERROR_TEXTS, errorCodeFor } from './error-catalog';

describe('errorCodeFor', () => {
  it('maps a fixed sentence to its code', () => {
    expect(errorCodeFor('Only DRAFT invoices can be edited')).toEqual({ code: 'E_ONLY_DRAFT_INVOICES_CAN_BE_EDITED' });
  });

  it('maps a sentence with values and returns the values', () => {
    const hit = errorCodeFor('Cannot approve a leave request with status \'APPROVED\'. Only PENDING requests can be approved.');
    expect(hit?.code).toMatch(/^E_CANNOT_APPROVE_A_LEAVE_REQUEST/);
    expect(hit?.params).toEqual({ status: 'APPROVED' });
  });

  it('maps a sentence cut at an escaped quote by its start', () => {
    expect(errorCodeFor("You cannot view this doctor's patients")?.code).toBeTruthy();
  });

  it('keeps a sentence that already is a code', () => {
    expect(errorCodeFor('INVOICE_NOT_DRAFT')).toEqual({ code: 'INVOICE_NOT_DRAFT' });
  });

  it('returns null for an unknown sentence', () => {
    expect(errorCodeFor('Something nobody wrote')).toBeNull();
  });

  it('has unique codes and valid patterns', () => {
    const codes = [...Object.values(ERROR_TEXTS), ...ERROR_PREFIXES.map((p) => p[1]), ...ERROR_PATTERNS.map((p) => p[1])];
    expect(new Set(codes).size).toBe(codes.length);
    for (const [re] of ERROR_PATTERNS) expect(re).toBeInstanceOf(RegExp);
  });
});
