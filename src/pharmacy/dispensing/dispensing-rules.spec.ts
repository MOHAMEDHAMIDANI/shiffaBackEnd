import { blockReasonFor, normalizeDci, substitutionCheck } from './dispensing.service';
import { SubstitutionReason } from './entity/dispensing.entity';

describe('dispensing rules', () => {
  const amox = { medicationId: 'm-clamoxyl', dci: 'Amoxicilline' };

  describe('substitutionCheck', () => {
    it('same catalog medication is not a substitution', () => {
      expect(substitutionCheck('m-clamoxyl', 'Amoxicilline', false, amox)).toEqual({ isSubstitution: false, reason: null });
    });

    it('generic with the same DCI is allowed when the doctor allowed generics', () => {
      const r = substitutionCheck('m-clamoxyl', 'AMOXICILLINE', true, { medicationId: 'm-generic', dci: 'amoxicilline' });
      expect(r).toEqual({ isSubstitution: true, reason: SubstitutionReason.GENERIC });
    });

    it('generic refused when the doctor did not allow it', () => {
      expect(substitutionCheck('m-clamoxyl', 'Amoxicilline', false, { medicationId: 'm-generic', dci: 'Amoxicilline' }).error).toBeDefined();
    });

    it('different active ingredient refused without prescriber approval', () => {
      expect(substitutionCheck('m-clamoxyl', 'Amoxicilline', true, { medicationId: 'm-x', dci: 'Céfixime' }).error).toBeDefined();
      expect(
        substitutionCheck('m-clamoxyl', 'Amoxicilline', true, { medicationId: 'm-x', dci: 'Céfixime' }, SubstitutionReason.PRESCRIBER_APPROVED),
      ).toEqual({ isSubstitution: true, reason: SubstitutionReason.PRESCRIBER_APPROVED });
    });

    it('free-text prescribed line leaves it to the pharmacist', () => {
      expect(substitutionCheck(null, null, false, amox)).toEqual({ isSubstitution: false, reason: null });
    });
  });

  it('normalizes DCI accents and punctuation', () => {
    expect(normalizeDci('Acide acétylsalicylique')).toBe(normalizeDci('ACIDE ACETYLSALICYLIQUE'));
  });

  describe('blockReasonFor', () => {
    const ok = { status: 'ACTIVE', dispensingStatus: 'NOT_DISPENSED', expiryDate: '2999-01-01' };
    it('allows a valid prescription', () => {
      expect(blockReasonFor(ok, { status: 'VALID' })).toBeNull();
      expect(blockReasonFor({ ...ok, dispensingStatus: 'PARTIALLY_DISPENSED' }, { status: 'PARTIALLY_DISPENSED' })).toBeNull();
    });
    it('blocks drafts, revoked, expired, fully dispensed and bad signatures', () => {
      expect(blockReasonFor({ ...ok, status: 'DRAFT' }, null)).toBe('DRAFT');
      expect(blockReasonFor({ ...ok, status: 'REVOKED' }, null)).toBe('REVOKED');
      expect(blockReasonFor({ ...ok, expiryDate: '2000-01-01' }, null)).toBe('EXPIRED');
      expect(blockReasonFor({ ...ok, dispensingStatus: 'DISPENSED' }, null)).toBe('ALREADY_DISPENSED');
      expect(blockReasonFor(ok, { status: 'INVALID' })).toBe('INVALID_SIGNATURE');
    });
  });
});
