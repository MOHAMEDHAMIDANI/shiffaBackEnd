import { DeliveryStatus as S, MAX_OTP_ATTEMPTS, canTransition, checkOtpAttempt } from './delivery-state';

describe('delivery state machine', () => {
  it('follows the happy path', () => {
    expect(canTransition(S.PENDING_ASSIGNMENT, S.ASSIGNED)).toBe(true);
    expect(canTransition(S.ASSIGNED, S.PICKED_UP)).toBe(true);
    expect(canTransition(S.PICKED_UP, S.EN_ROUTE)).toBe(true);
    expect(canTransition(S.EN_ROUTE, S.DELIVERED)).toBe(true);
  });

  it('allows reassignment, cancel before pickup, and failure → return', () => {
    expect(canTransition(S.ASSIGNED, S.ASSIGNED)).toBe(true);
    expect(canTransition(S.ASSIGNED, S.CANCELLED)).toBe(true);
    expect(canTransition(S.EN_ROUTE, S.FAILED)).toBe(true);
    expect(canTransition(S.FAILED, S.RETURNED)).toBe(true);
  });

  it('rejects invalid transitions', () => {
    expect(canTransition(S.PENDING_ASSIGNMENT, S.DELIVERED)).toBe(false);
    expect(canTransition(S.EN_ROUTE, S.CANCELLED)).toBe(false);
    expect(canTransition(S.DELIVERED, S.FAILED)).toBe(false);
    expect(canTransition(S.CANCELLED, S.ASSIGNED)).toBe(false);
  });

  it('locks the OTP after too many wrong codes', () => {
    expect(checkOtpAttempt(0, true)).toEqual({ ok: true });
    expect(checkOtpAttempt(0, false)).toEqual({ ok: false, reason: 'WRONG', attemptsLeft: MAX_OTP_ATTEMPTS - 1 });
    expect(checkOtpAttempt(MAX_OTP_ATTEMPTS - 1, false)).toEqual({ ok: false, reason: 'WRONG', attemptsLeft: 0 });
    expect(checkOtpAttempt(MAX_OTP_ATTEMPTS, true)).toEqual({ ok: false, reason: 'LOCKED', attemptsLeft: 0 });
  });
});
